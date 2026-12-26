//! Entrega el video al reproductor como un enlace HTTP más, solo dentro de esta
//! computadora y solo a quien conoce la dirección.

use std::io::SeekFrom;
use std::sync::Arc;

use axum::body::Body;
use axum::extract::State;
use axum::http::header::{ACCEPT_RANGES, CONTENT_LENGTH, CONTENT_RANGE, RANGE};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use axum::Router;
use librqbit::ManagedTorrent;
use tokio::io::{AsyncReadExt, AsyncSeekExt};
use tokio::net::TcpListener;
use tokio_util::io::ReaderStream;

const CHUNK: usize = 64 * 1024;

#[derive(Clone)]
struct Video {
    torrent: Arc<ManagedTorrent>,
    file_index: usize,
}

/// Devuelve la dirección del video, distinta cada vez.
pub(crate) async fn serve(
    torrent: Arc<ManagedTorrent>,
    file_index: usize,
) -> anyhow::Result<String> {
    let mut key = [0; 16];
    getrandom::fill(&mut key)?;
    let path = format!("/{:032x}", u128::from_ne_bytes(key));
    let listener = TcpListener::bind("127.0.0.1:0").await?;
    let url = format!("http://{}{path}", listener.local_addr()?);
    let app = Router::new().route(&path, get(video)).with_state(Video {
        torrent,
        file_index,
    });
    tokio::spawn(async move {
        if let Err(error) = axum::serve(listener, app).await {
            log::error!("el servidor del video se detuvo: {error}");
        }
    });
    Ok(url)
}

async fn video(State(video): State<Video>, headers: HeaderMap) -> Response {
    let mut stream = match video.torrent.stream(video.file_index).await {
        Ok(stream) => stream,
        Err(error) => {
            log::error!("no se pudo leer el video: {error:#}");
            return StatusCode::INTERNAL_SERVER_ERROR.into_response();
        }
    };
    let length = stream.len();
    let range = headers.get(RANGE).and_then(|value| value.to_str().ok());
    let (status, start, end) = match range.map(|range| parse_range(range, length)) {
        None => (StatusCode::OK, 0, length),
        Some(Some((start, end))) => (StatusCode::PARTIAL_CONTENT, start, end),
        Some(None) => {
            let total = [(CONTENT_RANGE, format!("bytes */{length}"))];
            return (StatusCode::RANGE_NOT_SATISFIABLE, total).into_response();
        }
    };
    if stream.seek(SeekFrom::Start(start)).await.is_err() {
        return StatusCode::INTERNAL_SERVER_ERROR.into_response();
    }
    let body = Body::from_stream(ReaderStream::with_capacity(stream.take(end - start), CHUNK));
    let mut response = (
        status,
        [
            (ACCEPT_RANGES, "bytes".to_owned()),
            (CONTENT_LENGTH, (end - start).to_string()),
        ],
        body,
    )
        .into_response();
    if status == StatusCode::PARTIAL_CONTENT {
        let value = format!("bytes {start}-{}/{length}", end - 1);
        if let Ok(value) = value.parse() {
            response.headers_mut().insert(CONTENT_RANGE, value);
        }
    }
    response
}

/// Inicio y final (sin incluirlo) de `bytes=inicio-final` o `bytes=-últimos`.
fn parse_range(range: &str, length: u64) -> Option<(u64, u64)> {
    let (first, last) = range.strip_prefix("bytes=")?.split_once('-')?;
    let (start, end) = if first.is_empty() {
        (length.saturating_sub(last.parse().ok()?), length)
    } else if last.is_empty() {
        (first.parse().ok()?, length)
    } else {
        let end = last.parse::<u64>().ok()?.saturating_add(1);
        (first.parse().ok()?, end.min(length))
    };
    (start < end).then_some((start, end))
}

#[cfg(test)]
mod tests {
    use super::parse_range;

    #[test]
    fn understands_the_ranges_players_ask_for() {
        for (range, expected) in [
            ("bytes=0-", Some((0, 100))),
            ("bytes=10-19", Some((10, 20))),
            ("bytes=90-500", Some((90, 100))),
            ("bytes=-10", Some((90, 100))),
            ("bytes=100-", None),
            ("bytes=20-10", None),
            ("bytes=a-b", None),
            ("0-10", None),
        ] {
            assert_eq!(parse_range(range, 100), expected, "{range}");
        }
    }
}
