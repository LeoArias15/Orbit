//! Le entrega a la tele lo que no puede pedir sola: videos que exigen cabeceras,
//! los que solo existen en esta computadora y los subtítulos en WebVTT.
//!
//! Escucha solo en la dirección que ve la tele y solo responde a quien conoce la
//! ruta, distinta cada vez. Se cierra al dejar de enviar.

use std::io;
use std::net::IpAddr;
use std::sync::Arc;
use std::time::Duration;

use axum::body::Body;
use axum::extract::{Path, State};
use axum::http::header::{
    ACCEPT_ENCODING, ACCEPT_RANGES, ACCESS_CONTROL_ALLOW_HEADERS, ACCESS_CONTROL_ALLOW_ORIGIN,
    ACCESS_CONTROL_EXPOSE_HEADERS, CONTENT_LENGTH, CONTENT_RANGE, CONTENT_TYPE, RANGE,
};
use axum::http::{HeaderMap, HeaderValue, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use axum::Router;
use reqwest::Client;
use tokio::net::TcpListener;
use tokio::task::JoinHandle;

const CONNECT_TIMEOUT: Duration = Duration::from_secs(10);

pub struct Content {
    pub client: Client,
    pub url: String,
    pub headers: HeaderMap,
    pub kind: &'static str,
    pub subtitle: Option<String>,
}

pub struct Server {
    base: String,
    task: JoinHandle<()>,
}

impl Drop for Server {
    fn drop(&mut self) {
        self.task.abort();
    }
}

impl Server {
    pub async fn open(ip: IpAddr, content: Content) -> io::Result<Self> {
        let mut key = [0; 16];
        getrandom::fill(&mut key).map_err(io::Error::other)?;
        let key = format!("{:032x}", u128::from_ne_bytes(key));
        let listener = TcpListener::bind((ip, 0)).await?;
        let base = format!("http://{}/{key}", listener.local_addr()?);
        let app = Router::new()
            .route(
                &format!("/{key}/{{name}}"),
                get(answer).options(|| async { open_to_the_tv(StatusCode::NO_CONTENT) }),
            )
            .with_state(Arc::new(content));
        let task = tokio::spawn(async move {
            if let Err(error) = axum::serve(listener, app).await {
                log::error!("el servidor para la tele se detuvo: {error}");
            }
        });
        Ok(Self { base, task })
    }

    pub fn video(&self) -> String {
        format!("{}/video", self.base)
    }

    pub fn subtitle(&self) -> String {
        format!("{}/subtitulos.vtt", self.base)
    }
}

/// Sin límite de tiempo total: una película dura horas.
pub fn client() -> reqwest::Result<Client> {
    Client::builder()
        .user_agent(concat!("Orbit/", env!("CARGO_PKG_VERSION")))
        .connect_timeout(CONNECT_TIMEOUT)
        .build()
}

/// El receptor de Google es una página web: sin esto no puede leer la respuesta.
fn open_to_the_tv(response: impl IntoResponse) -> Response {
    let mut response = response.into_response();
    let headers = response.headers_mut();
    let any = HeaderValue::from_static("*");
    headers.insert(ACCESS_CONTROL_ALLOW_ORIGIN, any);
    let allowed = HeaderValue::from_static("Content-Type, Accept-Encoding, Range");
    headers.insert(ACCESS_CONTROL_ALLOW_HEADERS, allowed);
    let exposed = HeaderValue::from_static("Content-Length, Content-Range, Accept-Ranges");
    headers.insert(ACCESS_CONTROL_EXPOSE_HEADERS, exposed);
    response
}

async fn answer(
    State(content): State<Arc<Content>>,
    Path(name): Path<String>,
    asked: HeaderMap,
) -> Response {
    open_to_the_tv(match (name.as_str(), &content.subtitle) {
        ("video", _) => video(&content, &asked).await,
        ("subtitulos.vtt", Some(text)) => {
            ([(CONTENT_TYPE, "text/vtt; charset=utf-8")], text.clone()).into_response()
        }
        _ => StatusCode::NOT_FOUND.into_response(),
    })
}

async fn video(content: &Content, asked: &HeaderMap) -> Response {
    let mut headers = content.headers.clone();
    headers.insert(ACCEPT_ENCODING, HeaderValue::from_static("identity"));
    if let Some(range) = asked.get(RANGE) {
        headers.insert(RANGE, range.clone());
    }
    let request = content.client.get(&content.url).headers(headers);
    let source = match request.send().await {
        Ok(source) => source,
        Err(error) => {
            log::warn!("la fuente no le respondió a la tele: {error}");
            return StatusCode::BAD_GATEWAY.into_response();
        }
    };
    let status = source.status();
    let given = source.headers().clone();
    let mut response = (status, Body::from_stream(source.bytes_stream())).into_response();
    let headers = response.headers_mut();
    for name in [CONTENT_LENGTH, CONTENT_RANGE, ACCEPT_RANGES] {
        if let Some(value) = given.get(&name) {
            headers.insert(name, value.clone());
        }
    }
    headers.insert(CONTENT_TYPE, HeaderValue::from_static(content.kind));
    response
}

/// Pasa un subtítulo SRT a WebVTT, lo único que entiende la tele. `None` si no es
/// ninguno de los dos.
pub fn web_vtt(bytes: &[u8]) -> Option<String> {
    // Los que no son UTF-8 suelen venir en Latin-1, donde cada byte es una letra.
    let text = match std::str::from_utf8(bytes) {
        Ok(text) => text.to_owned(),
        Err(_) => bytes.iter().copied().map(char::from).collect(),
    };
    let text = text.trim_start_matches('\u{feff}').replace("\r\n", "\n");
    if text.starts_with("WEBVTT") {
        return Some(text);
    }
    let mut times = 0;
    let lines: Vec<String> = text
        .lines()
        .map(|line| {
            if line.contains("-->") {
                times += 1;
                line.replace(',', ".")
            } else {
                line.to_owned()
            }
        })
        .collect();
    (times > 0).then(|| format!("WEBVTT\n\n{}\n", lines.join("\n")))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn turns_srt_into_web_vtt() {
        let srt = b"1\r\n00:00:01,500 --> 00:00:03,000\r\nHola, ma\xf1ana\r\n";
        assert_eq!(
            web_vtt(srt).unwrap(),
            "WEBVTT\n\n1\n00:00:01.500 --> 00:00:03.000\nHola, mañana\n"
        );
        let vtt = "\u{feff}WEBVTT\n\n00:01.000 --> 00:02.000\nA, b\n";
        assert_eq!(web_vtt(vtt.as_bytes()).unwrap(), &vtt[3..]);
        assert_eq!(web_vtt(b"<html>No existe</html>"), None);
    }

    #[test]
    fn passes_on_headers_and_ranges() {
        async fn source(asked: HeaderMap) -> Response {
            if asked.get("x-clave").is_none() {
                return StatusCode::FORBIDDEN.into_response();
            }
            let range = [(CONTENT_RANGE, "bytes 2-4/9")];
            assert_eq!(asked[RANGE], "bytes=2-4");
            (StatusCode::PARTIAL_CONTENT, range, "cde").into_response()
        }
        tauri::async_runtime::block_on(async {
            let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
            let url = format!("http://{}/", listener.local_addr().unwrap());
            let app = Router::new().route("/", get(source));
            tokio::spawn(async move { axum::serve(listener, app).await });

            let client = client().unwrap();
            let mut headers = HeaderMap::new();
            headers.insert("x-clave", HeaderValue::from_static("1"));
            let content = Content {
                client: client.clone(),
                url,
                headers,
                kind: "video/mp4",
                subtitle: None,
            };
            let ip = "127.0.0.1".parse().unwrap();
            let server = Server::open(ip, content).await.unwrap();
            let request = client.get(server.video()).header(RANGE, "bytes=2-4");
            let answer = request.send().await.unwrap();
            assert_eq!(answer.status(), 206);
            assert_eq!(answer.headers()[CONTENT_RANGE], "bytes 2-4/9");
            assert_eq!(answer.headers()[CONTENT_TYPE], "video/mp4");
            assert_eq!(answer.headers()[ACCESS_CONTROL_ALLOW_ORIGIN], "*");
            assert_eq!(answer.text().await.unwrap(), "cde");

            let guess = server.video().replace("/video", "0/video");
            assert_eq!(client.get(guess).send().await.unwrap().status(), 404);
            let missing = client.get(server.subtitle()).send().await.unwrap();
            assert_eq!(missing.status(), 404);
        });
    }
}
