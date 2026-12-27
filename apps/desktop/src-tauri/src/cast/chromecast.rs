//! Conversación con un Chromecast: abre su reproductor, le da el video y sigue su
//! estado hasta que termina.

use std::collections::HashMap;
use std::net::{IpAddr, SocketAddr};
use std::sync::Arc;
use std::time::Duration;

use orbit_player::{PlayerState, Status};
use reqwest::header::{HeaderMap, HeaderName, HeaderValue, CONTENT_TYPE, RANGE};
use reqwest::{Client, Url};
use serde_json::{json, Value};
use tokio::io::{split, AsyncRead, AsyncWrite, WriteHalf};
use tokio::net::TcpStream;
use tokio::sync::mpsc::{channel, UnboundedReceiver};
use tokio::time::{interval, timeout, Instant};
use tokio_rustls::rustls::client::danger::{
    HandshakeSignatureValid, ServerCertVerified, ServerCertVerifier,
};
use tokio_rustls::rustls::crypto::{aws_lc_rs, CryptoProvider};
use tokio_rustls::rustls::pki_types::{CertificateDer, ServerName, UnixTime};
use tokio_rustls::rustls::{
    ClientConfig, DigitallySignedStruct, Error as TlsError, SignatureScheme,
};
use tokio_rustls::TlsConnector;

use super::server::{self, Content, Server};
use super::wire::{self, Message};
use super::{Order, Video};
use crate::source_check::{recognize, SourceCheck};

/// Reproductor que Google ofrece a cualquier app, sin registrarla.
const PLAYER_APP: &str = "CC1AD845";
const PLATFORM: &str = "receiver-0";
const CONNECTION: &str = "urn:x-cast:com.google.cast.tp.connection";
const HEARTBEAT: &str = "urn:x-cast:com.google.cast.tp.heartbeat";
const RECEIVER: &str = "urn:x-cast:com.google.cast.receiver";
const MEDIA: &str = "urn:x-cast:com.google.cast.media";

const CONNECT_TIMEOUT: Duration = Duration::from_secs(8);
const PROBE_TIMEOUT: Duration = Duration::from_secs(15);
const LOAD_TIMEOUT: Duration = Duration::from_secs(45);
/// Sin noticias durante este tiempo, la tele se apagó o perdió la red.
const SILENCE: Duration = Duration::from_secs(15);
const TICK: Duration = Duration::from_secs(1);
const HEAD_BYTES: usize = 4096;
const MAX_SUBTITLE_BYTES: usize = 5 * 1024 * 1024;

const LOST: &str = "Se perdió la conexión con la tele.";
const CANT_PLAY: &str = "La tele no pudo abrir esta fuente. Prueba con otra.";
const NO_ANSWER: &str = "La fuente no responde. Prueba con otra.";

#[derive(Debug, PartialEq)]
pub enum End {
    Finished,
    /// Lo pidió la persona desde Orbit.
    Stopped,
}

pub async fn play(
    address: SocketAddr,
    client: &Client,
    video: &Video,
    orders: UnboundedReceiver<Order>,
    report: impl Fn(&PlayerState),
) -> Result<End, String> {
    let connecting = timeout(CONNECT_TIMEOUT, connect(address));
    let (stream, own_ip) = match connecting.await {
        Ok(Ok(connected)) => connected,
        failed => {
            log::warn!("la tele no aceptó la conexión: {:?}", failed.err());
            return Err("No se pudo conectar con la tele.".into());
        }
    };
    // El servidor vive mientras dure la sesión.
    let (media, _server) = prepare(client, video, own_ip).await?;
    let start = video.start;
    Session::new(stream, media, start, report).run(orders).await
}

async fn connect(
    address: SocketAddr,
) -> std::io::Result<(tokio_rustls::client::TlsStream<TcpStream>, IpAddr)> {
    let stream = TcpStream::connect(address).await?;
    let own_ip = stream.local_addr()?.ip();
    let provider = Arc::new(aws_lc_rs::default_provider());
    let config = ClientConfig::builder_with_provider(Arc::clone(&provider))
        .with_safe_default_protocol_versions()
        .map_err(std::io::Error::other)?
        .dangerous()
        .with_custom_certificate_verifier(Arc::new(OwnCertificate(provider)))
        .with_no_client_auth();
    let name = ServerName::from(address.ip());
    let stream = TlsConnector::from(Arc::new(config))
        .connect(name, stream)
        .await?;
    Ok((stream, own_ip))
}

/// Cada Chromecast firma su propio certificado, así que no hay con qué
/// compararlo. Solo se usa con los aparatos que la persona elige en su red.
#[derive(Debug)]
struct OwnCertificate(Arc<CryptoProvider>);

impl ServerCertVerifier for OwnCertificate {
    fn verify_server_cert(
        &self,
        _: &CertificateDer<'_>,
        _: &[CertificateDer<'_>],
        _: &ServerName<'_>,
        _: &[u8],
        _: UnixTime,
    ) -> Result<ServerCertVerified, TlsError> {
        Ok(ServerCertVerified::assertion())
    }

    fn verify_tls12_signature(
        &self,
        _: &[u8],
        _: &CertificateDer<'_>,
        _: &DigitallySignedStruct,
    ) -> Result<HandshakeSignatureValid, TlsError> {
        Ok(HandshakeSignatureValid::assertion())
    }

    fn verify_tls13_signature(
        &self,
        _: &[u8],
        _: &CertificateDer<'_>,
        _: &DigitallySignedStruct,
    ) -> Result<HandshakeSignatureValid, TlsError> {
        Ok(HandshakeSignatureValid::assertion())
    }

    fn supported_verify_schemes(&self) -> Vec<SignatureScheme> {
        self.0.signature_verification_algorithms.supported_schemes()
    }
}

/// Lo que se le pide abrir a la tele. Si puede abrir el enlace sola, se le da tal
/// cual; si no, pasa por esta computadora.
async fn prepare(
    client: &Client,
    video: &Video,
    own_ip: IpAddr,
) -> Result<(Value, Option<Server>), String> {
    let headers = read_headers(&video.headers).ok_or(NO_ANSWER)?;
    let streaming = server::client().map_err(|error| error.to_string())?;
    let kind = timeout(PROBE_TIMEOUT, probe(&streaming, &video.url, &headers))
        .await
        .ok()
        .flatten()
        .ok_or(NO_ANSWER)?;
    let subtitle = match &video.subtitle {
        Some(subtitle) => fetch_subtitle(client, &subtitle.url).await,
        None => None,
    };
    let list = matches!(kind, "application/x-mpegurl" | "application/dash+xml");
    let own = is_own(&video.url);
    if list && (own || !headers.is_empty()) {
        return Err("Esta fuente no se puede enviar a la tele. Prueba con otra.".into());
    }
    let has_subtitle = subtitle.is_some();
    let through_us = !list && (own || has_subtitle || !headers.is_empty());
    let server = if through_us || has_subtitle {
        let content = Content {
            client: streaming,
            url: video.url.clone(),
            headers,
            kind,
            subtitle,
        };
        let opened = Server::open(own_ip, content).await;
        Some(opened.map_err(|error| {
            log::error!("no se pudo abrir el servidor para la tele: {error}");
            "No se pudo preparar el video para la tele."
        })?)
    } else {
        None
    };

    let url = match &server {
        Some(server) if through_us => server.video(),
        _ => video.url.clone(),
    };
    let mut details = json!({ "metadataType": 0, "title": video.title });
    if let Some(episode) = &video.episode {
        details["subtitle"] = json!(episode);
    }
    if let Some(image) = &video.image {
        details["images"] = json!([{ "url": image }]);
    }
    let mut request = json!({
        "type": "LOAD",
        "autoplay": true,
        "currentTime": video.start,
        "media": {
            "contentId": url,
            "contentType": kind,
            "streamType": "BUFFERED",
            "metadata": details,
        },
    });
    if let (Some(server), Some(subtitle), true) = (&server, &video.subtitle, has_subtitle) {
        request["media"]["tracks"] = json!([{
            "trackId": 1,
            "type": "TEXT",
            "subtype": "SUBTITLES",
            "trackContentId": server.subtitle(),
            "trackContentType": "text/vtt",
            "name": subtitle.title,
            "language": subtitle.language,
        }]);
        request["activeTrackIds"] = json!([1]);
    }
    Ok((request, server))
}

fn read_headers(headers: &HashMap<String, String>) -> Option<HeaderMap> {
    let mut fields = HeaderMap::new();
    for (name, value) in headers {
        let name = HeaderName::from_bytes(name.as_bytes()).ok()?;
        fields.insert(name, HeaderValue::from_str(value).ok()?);
    }
    Some(fields)
}

/// Si el enlace solo sirve dentro de esta computadora, como los del módulo P2P.
fn is_own(url: &str) -> bool {
    let Ok(url) = Url::parse(url) else {
        return false;
    };
    let host = url.host_str().unwrap_or_default();
    let ip: Option<IpAddr> = host.trim_matches(['[', ']']).parse().ok();
    host == "localhost" || ip.is_some_and(|ip| ip.is_loopback())
}

/// Tipo del video según lo que trae. `None` si no abre o no es un video.
async fn probe(client: &Client, url: &str, headers: &HeaderMap) -> Option<&'static str> {
    let range = format!("bytes=0-{}", HEAD_BYTES - 1);
    let request = client
        .get(url)
        .headers(headers.clone())
        .header(RANGE, range);
    let mut response = request.send().await.ok()?.error_for_status().ok()?;
    let declared = response.headers().get(CONTENT_TYPE);
    let declared = declared.and_then(|value| value.to_str().ok());
    let declared = declared.unwrap_or_default().to_ascii_lowercase();
    let mut head = Vec::new();
    while head.len() < HEAD_BYTES {
        match response.chunk().await.ok()? {
            Some(chunk) => head.extend_from_slice(&chunk),
            None => break,
        }
    }
    content_type(&declared, &head)
}

fn content_type(declared: &str, head: &[u8]) -> Option<&'static str> {
    let has = |mark: &[u8]| head.windows(mark.len()).any(|part| part == mark);
    match recognize(declared, head) {
        SourceCheck::Hls => Some("application/x-mpegurl"),
        SourceCheck::Dash => Some("application/dash+xml"),
        SourceCheck::File if head.starts_with(&[0x1a, 0x45, 0xdf, 0xa3]) => Some(if has(b"webm") {
            "video/webm"
        } else {
            "video/x-matroska"
        }),
        SourceCheck::File if head[0] == 0x47 && head.get(188) == Some(&0x47) => Some("video/mp2t"),
        SourceCheck::File => Some("video/mp4"),
        _ => None,
    }
}

/// Sin subtítulos se ve igual: un fallo aquí no detiene el envío.
async fn fetch_subtitle(client: &Client, url: &str) -> Option<String> {
    let mut response = client.get(url).send().await.ok()?.error_for_status().ok()?;
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.ok()? {
        if bytes.len() + chunk.len() > MAX_SUBTITLE_BYTES {
            return None;
        }
        bytes.extend_from_slice(&chunk);
    }
    server::web_vtt(&bytes)
}

struct Session<S, R> {
    stream: Option<tokio::io::ReadHalf<S>>,
    writer: WriteHalf<S>,
    report: R,
    load: Value,
    state: PlayerState,
    requests: u64,
    launch: u64,
    /// Dirección del reproductor dentro de la tele, cuando ya abrió.
    player: Option<String>,
    app: Option<String>,
    /// El video, cuando la tele ya lo aceptó.
    media: Option<i64>,
}

impl<S: AsyncRead + AsyncWrite + Send + 'static, R: Fn(&PlayerState)> Session<S, R> {
    fn new(stream: S, load: Value, start: f64, report: R) -> Self {
        let (reader, writer) = split(stream);
        Self {
            stream: Some(reader),
            writer,
            report,
            load,
            state: PlayerState {
                status: Status::Loading,
                position: start,
                ..PlayerState::default()
            },
            requests: 0,
            launch: 0,
            player: None,
            app: None,
            media: None,
        }
    }

    async fn run(mut self, mut orders: UnboundedReceiver<Order>) -> Result<End, String> {
        // Leer a medias pierde el mensaje, así que lo hace una tarea que nadie interrumpe.
        let (sender, mut messages) = channel(16);
        let mut reader = self.stream.take().ok_or(LOST)?;
        let reading = tokio::spawn(async move {
            while let Ok(message) = wire::receive(&mut reader).await {
                if sender.send(message).await.is_err() {
                    break;
                }
            }
        });
        let end = self.follow(&mut messages, &mut orders).await;
        reading.abort();
        end
    }

    async fn follow(
        &mut self,
        messages: &mut tokio::sync::mpsc::Receiver<Message>,
        orders: &mut UnboundedReceiver<Order>,
    ) -> Result<End, String> {
        (self.report)(&self.state);
        self.send(PLATFORM, CONNECTION, json!({ "type": "CONNECT" }))
            .await?;
        self.launch = self
            .ask(
                PLATFORM,
                RECEIVER,
                json!({ "type": "LAUNCH", "appId": PLAYER_APP }),
            )
            .await?;
        let began = Instant::now();
        let mut heard = began;
        let mut tick = interval(TICK);
        loop {
            tokio::select! {
                message = messages.recv() => {
                    heard = Instant::now();
                    if let Some(end) = self.read(message.ok_or(LOST)?).await? {
                        return Ok(end);
                    }
                }
                order = orders.recv() => match order {
                    Some(Order::Stop) => {
                        self.stop().await?;
                        return Ok(End::Stopped);
                    }
                    Some(order) => self.obey(order).await?,
                    None => return Ok(End::Stopped),
                },
                _ = tick.tick() => {
                    if heard.elapsed() > SILENCE {
                        return Err(LOST.into());
                    }
                    if self.state.status == Status::Loading && began.elapsed() > LOAD_TIMEOUT {
                        self.stop().await?;
                        return Err(CANT_PLAY.into());
                    }
                    self.send(PLATFORM, HEARTBEAT, json!({ "type": "PING" })).await?;
                    if self.media.is_some() {
                        self.control(json!({ "type": "GET_STATUS" })).await?;
                    }
                }
            }
        }
    }

    async fn send(&mut self, to: &str, namespace: &str, body: Value) -> Result<(), String> {
        let message = Message {
            peer: to.into(),
            namespace: namespace.into(),
            json: body.to_string(),
        };
        let sent = timeout(SILENCE, wire::send(&mut self.writer, &message)).await;
        sent.ok().and_then(Result::ok).ok_or_else(|| LOST.into())
    }

    async fn ask(&mut self, to: &str, namespace: &str, mut body: Value) -> Result<u64, String> {
        self.requests += 1;
        body["requestId"] = json!(self.requests);
        self.send(to, namespace, body).await?;
        Ok(self.requests)
    }

    /// Una orden para el video que está puesto. Antes de que cargue no hay a quién.
    async fn control(&mut self, mut body: Value) -> Result<(), String> {
        let (Some(player), Some(media)) = (self.player.clone(), self.media) else {
            return Ok(());
        };
        body["mediaSessionId"] = json!(media);
        self.ask(&player, MEDIA, body).await.map(drop)
    }

    async fn obey(&mut self, order: Order) -> Result<(), String> {
        match order {
            Order::Pause { paused } => {
                let kind = if paused { "PAUSE" } else { "PLAY" };
                self.control(json!({ "type": kind })).await
            }
            Order::Seek { seconds } => {
                self.control(json!({ "type": "SEEK", "currentTime": seconds.max(0.0) }))
                    .await
            }
            Order::Volume { volume } => {
                let level = (volume / 100.0).clamp(0.0, 1.0);
                self.volume(json!({ "level": level })).await
            }
            Order::Mute { muted } => self.volume(json!({ "muted": muted })).await,
            Order::Stop => self.stop().await,
        }
    }

    async fn volume(&mut self, volume: Value) -> Result<(), String> {
        let body = json!({ "type": "SET_VOLUME", "volume": volume });
        self.ask(PLATFORM, RECEIVER, body).await.map(drop)
    }

    async fn stop(&mut self) -> Result<(), String> {
        let Some(app) = &self.app else { return Ok(()) };
        let body = json!({ "type": "STOP", "sessionId": app });
        self.ask(PLATFORM, RECEIVER, body).await.map(drop)
    }

    async fn read(&mut self, message: Message) -> Result<Option<End>, String> {
        let Ok(body) = serde_json::from_str::<Value>(&message.json) else {
            return Ok(None);
        };
        let kind = body["type"].as_str().unwrap_or_default();
        match (message.namespace.as_str(), kind) {
            (HEARTBEAT, "PING") => {
                let pong = json!({ "type": "PONG" });
                self.send(&message.peer, HEARTBEAT, pong).await?;
            }
            (CONNECTION, "CLOSE") if Some(&message.peer) == self.player.as_ref() => {
                return Err(self.closed());
            }
            (RECEIVER, "LAUNCH_ERROR") => {
                log::warn!("la tele no abrió su reproductor: {body}");
                return Err("La tele no pudo abrir su reproductor.".into());
            }
            (RECEIVER, "RECEIVER_STATUS") => self.read_platform(&body).await?,
            (MEDIA, "MEDIA_STATUS") => return self.read_media(&body["status"][0]),
            (MEDIA, "LOAD_FAILED" | "LOAD_CANCELLED") => {
                log::warn!("la tele no abrió el video: {body}");
                self.stop().await?;
                return Err(CANT_PLAY.into());
            }
            _ => {}
        }
        Ok(None)
    }

    fn closed(&self) -> String {
        "Se dejó de reproducir en la tele.".into()
    }

    async fn read_platform(&mut self, body: &Value) -> Result<(), String> {
        let status = &body["status"];
        if let Some(level) = status["volume"]["level"].as_f64() {
            self.state.volume = (level * 100.0).round();
        }
        if let Some(muted) = status["volume"]["muted"].as_bool() {
            self.state.muted = muted;
        }
        (self.report)(&self.state);

        let apps = status["applications"].as_array();
        let ours = apps.and_then(|apps| apps.iter().find(|app| app["appId"] == PLAYER_APP));
        let transport = ours.and_then(|app| app["transportId"].as_str());
        if self.player.is_some() {
            return match transport {
                Some(_) => Ok(()),
                None => Err(self.closed()),
            };
        }
        // Antes de responder a LAUNCH, puede contar cómo estaba.
        if body["requestId"].as_u64() == Some(self.launch) {
            self.launch = 0;
        }
        if let (0, Some(app), Some(transport)) = (self.launch, ours, transport) {
            self.app = app["sessionId"].as_str().map(Into::into);
            self.player = Some(transport.into());
            self.send(transport, CONNECTION, json!({ "type": "CONNECT" }))
                .await?;
            let mut load = self.load.take();
            load["sessionId"] = app["sessionId"].clone();
            self.ask(transport, MEDIA, load).await?;
        }
        Ok(())
    }

    fn read_media(&mut self, status: &Value) -> Result<Option<End>, String> {
        let Some(id) = status["mediaSessionId"].as_i64() else {
            return Ok(None);
        };
        let playing = status["playerState"].as_str().unwrap_or_default();
        if playing == "IDLE" {
            // Lo que había antes en la tele también avisa cuando se quita.
            if self.media.is_some_and(|media| media != id) {
                return Ok(None);
            }
            return match status["idleReason"].as_str() {
                Some("FINISHED") => Ok(Some(End::Finished)),
                Some("ERROR") => {
                    log::warn!("la tele no pudo seguir: {status}");
                    Err(CANT_PLAY.into())
                }
                Some("CANCELLED") => Err(self.closed()),
                _ => Ok(None),
            };
        }
        self.media = Some(id);
        let state = &mut self.state;
        if let Some(position) = status["currentTime"].as_f64() {
            state.position = position;
        }
        // Solo viene cuando cambia. En los directos es -1.
        if let Some(duration) = status["media"]["duration"].as_f64() {
            state.duration = Some(duration).filter(|duration| *duration > 0.0);
        }
        state.paused = playing == "PAUSED";
        state.buffering = playing == "BUFFERING";
        if matches!(playing, "PLAYING" | "PAUSED") {
            state.status = Status::Ready;
        }
        (self.report)(state);
        Ok(None)
    }
}

#[cfg(test)]
mod tests {
    use std::cell::RefCell;

    use tokio::io::{duplex, DuplexStream};
    use tokio::sync::mpsc::unbounded_channel;

    use super::*;

    async fn hear(tv: &mut DuplexStream, kind: &str) -> Value {
        loop {
            let message = wire::receive(tv).await.unwrap();
            let body: Value = serde_json::from_str(&message.json).unwrap();
            if body["type"] == kind {
                return body;
            }
        }
    }

    async fn say(tv: &mut DuplexStream, namespace: &str, body: Value) {
        let message = Message {
            peer: "*".into(),
            namespace: namespace.into(),
            json: body.to_string(),
        };
        wire::send(tv, &message).await.unwrap();
    }

    fn opened(request: &Value) -> Value {
        json!({ "type": "RECEIVER_STATUS", "requestId": request["requestId"], "status": {
            "volume": { "level": 0.4, "muted": false },
            "applications": [{ "appId": PLAYER_APP, "sessionId": "s", "transportId": "t" }],
        }})
    }

    fn status(state: &str, seconds: f64) -> Value {
        json!({ "type": "MEDIA_STATUS", "status": [{
            "mediaSessionId": 7, "playerState": state, "currentTime": seconds,
            "media": { "duration": 90.0 },
        }]})
    }

    #[test]
    fn opens_controls_and_finishes() {
        tauri::async_runtime::block_on(async {
            let (ours, mut tv) = duplex(1 << 16);
            let (orders, receiver) = unbounded_channel();
            let seen = RefCell::new(PlayerState::default());
            let load = json!({ "type": "LOAD", "currentTime": 30.0 });
            let session = Session::new(ours, load, 30.0, |state: &PlayerState| {
                seen.replace(state.clone());
            });
            let screen = async {
                let launch = hear(&mut tv, "LAUNCH").await;
                // Un aviso viejo, de antes de abrir, no cuenta.
                say(&mut tv, RECEIVER, opened(&json!({ "requestId": 0 }))).await;
                say(&mut tv, RECEIVER, opened(&launch)).await;
                let load = hear(&mut tv, "LOAD").await;
                assert_eq!(
                    (&load["currentTime"], &load["sessionId"]),
                    (&json!(30.0), &json!("s"))
                );
                let old = json!({ "type": "MEDIA_STATUS", "status": [{
                    "mediaSessionId": 6, "playerState": "IDLE", "idleReason": "INTERRUPTED",
                }]});
                say(&mut tv, MEDIA, old).await;
                say(&mut tv, MEDIA, status("PLAYING", 31.0)).await;
                hear(&mut tv, "GET_STATUS").await;
                {
                    let state = seen.borrow();
                    assert_eq!(state.status, Status::Ready);
                    assert_eq!((state.position, state.duration), (31.0, Some(90.0)));
                    assert_eq!(state.volume, 40.0);
                }
                orders.send(Order::Seek { seconds: 60.0 }).unwrap();
                let seek = hear(&mut tv, "SEEK").await;
                assert_eq!(
                    (&seek["currentTime"], &seek["mediaSessionId"]),
                    (&json!(60.0), &json!(7))
                );
                orders.send(Order::Volume { volume: 150.0 }).unwrap();
                assert_eq!(hear(&mut tv, "SET_VOLUME").await["volume"]["level"], 1.0);
                say(&mut tv, HEARTBEAT, json!({ "type": "PING" })).await;
                hear(&mut tv, "PONG").await;
                let end = json!({ "type": "MEDIA_STATUS", "status": [{
                    "mediaSessionId": 7, "playerState": "IDLE", "idleReason": "FINISHED",
                }]});
                say(&mut tv, MEDIA, end).await;
            };
            let (end, ()) = tokio::join!(session.run(receiver), screen);
            assert_eq!(end, Ok(End::Finished));
        });
    }

    #[test]
    fn explains_what_the_tv_could_not_do() {
        let ended = |answer: fn(&Value) -> Value| {
            tauri::async_runtime::block_on(async {
                let (ours, mut tv) = duplex(1 << 16);
                let (_orders, receiver) = unbounded_channel();
                let session = Session::new(ours, json!({ "type": "LOAD" }), 0.0, |_: &_| {});
                let screen = async {
                    let launch = hear(&mut tv, "LAUNCH").await;
                    say(&mut tv, RECEIVER, opened(&launch)).await;
                    let load = hear(&mut tv, "LOAD").await;
                    let answer = answer(&load);
                    let namespace = if answer["type"] == "LOAD_FAILED" {
                        MEDIA
                    } else {
                        RECEIVER
                    };
                    say(&mut tv, namespace, answer).await;
                };
                tokio::join!(session.run(receiver), screen).0
            })
        };
        let refused =
            ended(|load| json!({ "type": "LOAD_FAILED", "requestId": load["requestId"] }));
        assert_eq!(refused, Err(CANT_PLAY.into()));
        // Alguien la apagó o puso otra cosa.
        let left = ended(|_| json!({ "type": "RECEIVER_STATUS", "requestId": 0, "status": {} }));
        assert_eq!(left, Err("Se dejó de reproducir en la tele.".into()));
    }

    #[test]
    fn names_the_format_by_its_content() {
        let mut ts = vec![0; 200];
        (ts[0], ts[188]) = (0x47, 0x47);
        let mkv = b"\x1a\x45\xdf\xa3\0matroska";
        let webm = b"\x1a\x45\xdf\xa3\0webm";
        for (head, expected) in [
            (&b"\0\0\0\x20ftypisom"[..], Some("video/mp4")),
            (mkv, Some("video/x-matroska")),
            (webm, Some("video/webm")),
            (&ts, Some("video/mp2t")),
            (b"#EXTM3U\n", Some("application/x-mpegurl")),
            (b"<!doctype html>", None),
            (b"", None),
        ] {
            assert_eq!(content_type("", head), expected);
        }
    }

    #[test]
    fn knows_which_links_only_work_here() {
        for url in [
            "http://127.0.0.1:9/a",
            "http://localhost/a",
            "http://[::1]/a",
        ] {
            assert!(is_own(url), "{url}");
        }
        for url in ["https://a.org/v.mp4", "http://192.168.1.5/v.mp4", "nada"] {
            assert!(!is_own(url), "{url}");
        }
    }
}
