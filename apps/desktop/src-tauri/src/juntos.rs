//! Ver juntos: le entrega el video a Cinito, una página que lo muestra en el
//! navegador de esta computadora y se lo transmite a la otra persona.
//!
//! El servidor escucha solo en esta computadora y solo responde a quien conoce la
//! ruta, distinta cada vez. Orbit no sabe quién está en la sala: eso es de la página.

use std::collections::HashMap;
use std::io;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use axum::body::Body;
use axum::extract::{Query, State as Shared};
use axum::http::header::{
    ACCESS_CONTROL_ALLOW_HEADERS, ACCESS_CONTROL_ALLOW_ORIGIN, CACHE_CONTROL, CONTENT_TYPE,
};
use axum::http::{HeaderName, HeaderValue, StatusCode};
use axum::middleware::map_response;
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use orbit_player::{Conversion, Converter, PlayerEvent, PlayerState, Source, Status, Subtitle};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::net::{TcpListener, TcpStream};
use tokio::task::JoinHandle;
use tokio::time::timeout;
use tokio_util::io::ReaderStream;

use crate::media::MediaControls;
use crate::video::KeepAwake;

const PAGE: &str = "https://cinito.vercel.app";
/// Lo que puede tardar la fuente en dar las primeras imágenes.
const START_TIMEOUT: Duration = Duration::from_secs(60);

/// Mismos nombres que en apps/desktop/src/lib/backend.ts.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Video {
    url: String,
    headers: HashMap<String, String>,
    /// Segundo desde el que empieza.
    start: f64,
    duration: Option<f64>,
    title: String,
    languages: Vec<String>,
    /// Para cuando no se eligió un subtítulo.
    subtitle_languages: Vec<String>,
    audio: Option<i64>,
    subtitle_track: Option<i64>,
    subtitle_url: Option<String>,
    subtitle_delay: f64,
    subtitle_scale: f64,
}

/// Lo que la página necesita saber del video.
#[derive(Serialize)]
struct Details {
    version: u64,
    title: String,
    start: f64,
    duration: Option<f64>,
}

/// Lo que la página cuenta de su reproductor.
#[derive(Debug, Clone, Deserialize)]
struct Report {
    version: u64,
    position: f64,
    paused: bool,
    ended: bool,
}

type Listener = Box<dyn Fn(PlayerEvent) + Send + Sync>;

struct Content {
    video: Mutex<Video>,
    /// Sube con cada video, para que la página sepa que cambió.
    version: AtomicU64,
    /// La conversión en marcha: al adelantar empieza otra y esta se suelta.
    converter: Mutex<Option<Converter>>,
    listener: Listener,
}

struct Session {
    content: Arc<Content>,
    link: String,
    task: JoinHandle<()>,
}

impl Drop for Session {
    fn drop(&mut self) {
        self.task.abort();
        self.content.converter.lock().unwrap().take();
    }
}

impl Session {
    async fn open(page: &str, video: Video, listener: Listener) -> io::Result<Self> {
        let mut key = [0; 16];
        getrandom::fill(&mut key).map_err(io::Error::other)?;
        let key = format!("{:032x}", u128::from_ne_bytes(key));
        let socket = TcpListener::bind("127.0.0.1:0").await?;
        let port = socket.local_addr()?.port();
        let content = Arc::new(Content {
            video: Mutex::new(video),
            version: AtomicU64::new(1),
            converter: Mutex::default(),
            listener,
        });
        let origin = HeaderValue::from_str(page).map_err(io::Error::other)?;
        let app = Router::new()
            .route(&format!("/{key}/datos"), get(details).options(allowed))
            .route(&format!("/{key}/video"), get(stream).options(allowed))
            .route(&format!("/{key}/estado"), post(report).options(allowed))
            .layer(map_response(move |response| {
                let origin = origin.clone();
                async move { for_the_page(response, origin) }
            }))
            .with_state(Arc::clone(&content));
        let task = tokio::spawn(async move {
            if let Err(error) = axum::serve(socket, app).await {
                log::error!("el servidor para ver juntos se detuvo: {error}");
            }
        });
        // Lo que va después de # no sale del navegador.
        let link = format!("{page}/#orbit={port}.{key}");
        Ok(Self {
            content,
            link,
            task,
        })
    }

    fn replace(&self, video: Video) {
        *self.content.video.lock().unwrap() = video;
        self.content.version.fetch_add(1, Ordering::SeqCst);
    }
}

async fn allowed() -> StatusCode {
    StatusCode::NO_CONTENT
}

/// Solo Cinito puede leer las respuestas, no cualquier página abierta.
fn for_the_page(mut response: Response, origin: HeaderValue) -> Response {
    let headers = response.headers_mut();
    headers.insert(ACCESS_CONTROL_ALLOW_ORIGIN, origin);
    headers.insert(
        ACCESS_CONTROL_ALLOW_HEADERS,
        HeaderValue::from_static("Content-Type"),
    );
    // Chrome lo pide para que una página pública hable con esta computadora.
    headers.insert(
        HeaderName::from_static("access-control-allow-private-network"),
        HeaderValue::from_static("true"),
    );
    headers.insert(CACHE_CONTROL, HeaderValue::from_static("no-store"));
    response
}

async fn details(Shared(content): Shared<Arc<Content>>) -> Json<Details> {
    let video = content.video.lock().unwrap();
    Json(Details {
        version: content.version.load(Ordering::SeqCst),
        title: video.title.clone(),
        start: video.start,
        duration: video.duration,
    })
}

async fn report(Shared(content): Shared<Arc<Content>>, Json(report): Json<Report>) -> Json<u64> {
    let version = content.version.load(Ordering::SeqCst);
    // Un aviso del video anterior no cuenta para este.
    if report.version == version {
        let duration = content.video.lock().unwrap().duration;
        (content.listener)(if report.ended {
            PlayerEvent::Ended
        } else {
            PlayerEvent::State {
                state: PlayerState {
                    status: Status::Ready,
                    position: report.position,
                    paused: report.paused,
                    duration,
                    ..PlayerState::default()
                },
            }
        });
    }
    Json(version)
}

#[derive(Deserialize)]
struct From {
    t: f64,
}

/// El video convertido desde el segundo `t`, al ritmo en que se ve.
async fn stream(Shared(content): Shared<Arc<Content>>, Query(from): Query<From>) -> Response {
    let conversion = content.video.lock().unwrap().conversion(from.t);
    match convert(&content, &conversion).await {
        Ok(video) => (
            [(CONTENT_TYPE, "video/mp4")],
            Body::from_stream(ReaderStream::with_capacity(video, 64 * 1024)),
        )
            .into_response(),
        Err(error) => {
            log::warn!("no se pudo convertir el video: {error}");
            content.converter.lock().unwrap().take();
            StatusCode::BAD_GATEWAY.into_response()
        }
    }
}

async fn convert(content: &Content, conversion: &Conversion) -> io::Result<TcpStream> {
    let socket = TcpListener::bind("127.0.0.1:0").await?;
    let port = socket.local_addr()?.port();
    let converter = Converter::start(conversion, port).map_err(io::Error::other)?;
    *content.converter.lock().unwrap() = Some(converter);
    let (video, _) = timeout(START_TIMEOUT, socket.accept()).await??;
    Ok(video)
}

impl Video {
    fn conversion(&self, start: f64) -> Conversion {
        let subtitle = match (&self.subtitle_url, self.subtitle_track) {
            (Some(url), _) => Some(Subtitle::Url(url.clone())),
            (None, Some(track)) => Some(Subtitle::Track(track)),
            (None, None) => None,
        };
        Conversion {
            source: Source {
                url: self.url.clone(),
                headers: self.headers.clone().into_iter().collect(),
                start,
                languages: self.languages.clone(),
                subtitle_languages: self.subtitle_languages.clone(),
            },
            audio: self.audio,
            subtitle,
            subtitle_delay: self.subtitle_delay,
            subtitle_scale: self.subtitle_scale,
        }
    }
}

#[derive(Default)]
pub struct Together(Mutex<Option<Session>>);

/// La dirección que hay que abrir en el navegador. Con la página ya abierta, el
/// video cambia ahí mismo.
#[tauri::command]
pub async fn together_open(
    app: AppHandle,
    together: State<'_, Together>,
    video: Video,
) -> Result<String, String> {
    if let Some(session) = &*together.0.lock().unwrap() {
        session.replace(video);
        return Ok(session.link.clone());
    }
    let listener = Box::new(move |event: PlayerEvent| {
        if let PlayerEvent::State { state } = &event {
            follow(&app, state);
        }
        if let Err(error) = app.emit("together", &event) {
            log::error!("no se pudo avisar a la interfaz: {error}");
        }
    });
    let session = Session::open(PAGE, video, listener)
        .await
        .map_err(|error| {
            log::error!("no se pudo abrir el servidor para ver juntos: {error}");
            "No se pudo preparar el video para verlo juntos."
        })?;
    let link = session.link.clone();
    *together.0.lock().unwrap() = Some(session);
    Ok(link)
}

#[tauri::command]
pub fn together_close(app: AppHandle, together: State<'_, Together>) {
    if together.0.lock().unwrap().take().is_some() {
        follow(&app, &PlayerState::default());
    }
}

/// El video sale de esta computadora: no puede dormirse.
fn follow(app: &AppHandle, state: &PlayerState) {
    app.state::<KeepAwake>().follow(state);
    app.state::<MediaControls>().follow(state);
}

#[cfg(test)]
mod tests {
    use super::*;

    fn video() -> Video {
        Video {
            url: "http://127.0.0.1:9/nada.mkv".into(),
            headers: HashMap::new(),
            start: 12.0,
            duration: Some(90.0),
            title: "Una".into(),
            languages: vec![],
            subtitle_languages: vec![],
            audio: None,
            subtitle_track: Some(2),
            subtitle_url: None,
            subtitle_delay: 0.0,
            subtitle_scale: 1.0,
        }
    }

    #[test]
    fn a_subtitle_from_an_addon_goes_before_the_one_in_the_video() {
        let mut video = video();
        assert_eq!(video.conversion(0.0).subtitle, Some(Subtitle::Track(2)));
        video.subtitle_url = Some("https://a.org/es.srt".into());
        let chosen = Subtitle::Url("https://a.org/es.srt".into());
        assert_eq!(video.conversion(0.0).subtitle, Some(chosen));
    }

    #[test]
    fn answers_only_to_the_page_and_follows_the_video() {
        tauri::async_runtime::block_on(async {
            let events = Arc::new(Mutex::new(Vec::new()));
            let heard = Arc::clone(&events);
            let listener = Box::new(move |event| heard.lock().unwrap().push(event));
            let session = Session::open(PAGE, video(), listener).await.unwrap();
            let (page, secret) = session.link.split_once("/#orbit=").unwrap();
            assert_eq!(page, PAGE);
            let (port, key) = secret.split_once('.').unwrap();
            let base = format!("http://127.0.0.1:{port}");

            let client = reqwest::Client::new();
            let answer = client.get(format!("{base}/{key}/datos")).send().await;
            let answer = answer.unwrap();
            assert_eq!(answer.headers()[ACCESS_CONTROL_ALLOW_ORIGIN], PAGE);
            let details: serde_json::Value = answer.json().await.unwrap();
            assert_eq!(details["title"], "Una");
            assert_eq!(details["version"], 1);
            let guess = client.get(format!("{base}/0{key}/datos")).send().await;
            assert_eq!(guess.unwrap().status(), 404);

            let tell = |version: u64| {
                let report = serde_json::json!({
                    "version": version, "position": 30.0, "paused": true, "ended": false,
                });
                client
                    .post(format!("{base}/{key}/estado"))
                    .json(&report)
                    .send()
            };
            assert_eq!(tell(1).await.unwrap().text().await.unwrap(), "1");
            session.replace(Video {
                title: "Otra".into(),
                ..video()
            });
            assert_eq!(tell(1).await.unwrap().text().await.unwrap(), "2");
            let events = events.lock().unwrap();
            assert_eq!(events.len(), 1);
            let PlayerEvent::State { state } = &events[0] else {
                panic!("se esperaba el avance");
            };
            assert_eq!((state.position, state.duration), (30.0, Some(90.0)));
            assert!(state.paused);
        });
    }
}
