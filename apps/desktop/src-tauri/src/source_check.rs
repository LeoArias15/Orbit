//! Abre el principio de un enlace para saber si es un video antes de ofrecerlo.
//!
//! No intenta rodear nada: si el servidor pide permiso o el video está
//! protegido, la fuente se descarta.

use std::collections::HashMap;
use std::net::{IpAddr, SocketAddr};
use std::time::Duration;

use reqwest::header::{HeaderMap, HeaderName, HeaderValue, CONTENT_TYPE, LOCATION, RANGE};
use reqwest::{redirect, Client, StatusCode, Url};
use serde::Serialize;
use tokio::net::lookup_host;
use tokio::time::timeout;

const TIMEOUT: Duration = Duration::from_secs(8);
const MAX_REDIRECTS: usize = 5;
/// Basta para reconocer un archivo o una lista, sin descargar el video.
const HEAD_BYTES: usize = 16 * 1024;

/// Mismos nombres que `SourceCheck` en packages/addons/src/working.ts.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum SourceCheck {
    File,
    Hls,
    Dash,
    /// No se comprobó o el servidor pidió esperar. Puede funcionar.
    Unchecked,
    Page,
    Protected,
    Denied,
    Unavailable,
}

/// `addon_url` es el Add-on que dio el enlace: su propio servidor sí puede estar
/// en la red de casa, porque la persona lo instaló.
#[tauri::command]
pub async fn check_source(
    url: String,
    headers: HashMap<String, String>,
    addon_url: String,
) -> SourceCheck {
    let trusted = Url::parse(&addon_url).ok();
    let checked = timeout(TIMEOUT, open(&url, &headers, trusted.as_ref())).await;
    checked.ok().flatten().unwrap_or(SourceCheck::Unavailable)
}

/// `None` si el enlace no responde.
async fn open(
    url: &str,
    headers: &HashMap<String, String>,
    trusted: Option<&Url>,
) -> Option<SourceCheck> {
    let mut url = Url::parse(url).ok()?;
    let mut fields = HeaderMap::new();
    for (name, value) in headers {
        let name = HeaderName::from_bytes(name.as_bytes()).ok()?;
        fields.insert(name, HeaderValue::from_str(value).ok()?);
    }
    fields.insert(RANGE, HeaderValue::from_static("bytes=0-16383"));

    for _ in 0..=MAX_REDIRECTS {
        if !matches!(url.scheme(), "http" | "https") {
            return None;
        }
        let host = url.host_str()?.to_owned();
        let port = url.port_or_known_default()?;
        let addresses: Vec<SocketAddr> = lookup_host((host.trim_matches(['[', ']']), port))
            .await
            .ok()?
            .collect();
        // Un Add-on no debe poder usar Orbit para tocar aparatos de la casa.
        let own = trusted.is_some_and(|trusted| trusted.origin() == url.origin());
        if !own && addresses.iter().any(|address| is_home(address.ip())) {
            return Some(SourceCheck::Unchecked);
        }
        // Se conecta a las direcciones recién revisadas, no a otras.
        let client = Client::builder()
            .user_agent(concat!("Orbit/", env!("CARGO_PKG_VERSION")))
            .redirect(redirect::Policy::none())
            .resolve_to_addrs(&host, &addresses)
            .build()
            .ok()?;
        let mut response = client
            .get(url.clone())
            .headers(fields.clone())
            .send()
            .await
            .ok()?;
        let status = response.status();
        if status.is_redirection() {
            let location = response.headers().get(LOCATION)?.to_str().ok()?;
            url = url.join(location).ok()?;
            continue;
        }
        if !status.is_success() {
            return Some(refusal(status));
        }
        let kind = response
            .headers()
            .get(CONTENT_TYPE)
            .and_then(|value| value.to_str().ok())
            .unwrap_or_default()
            .to_ascii_lowercase();
        let mut head = Vec::new();
        while head.len() < HEAD_BYTES {
            match response.chunk().await.ok()? {
                Some(chunk) => head.extend_from_slice(&chunk),
                None => break,
            }
        }
        return Some(recognize(&kind, &head));
    }
    None
}

fn refusal(status: StatusCode) -> SourceCheck {
    match status {
        StatusCode::UNAUTHORIZED
        | StatusCode::FORBIDDEN
        | StatusCode::PAYMENT_REQUIRED
        | StatusCode::UNAVAILABLE_FOR_LEGAL_REASONS => SourceCheck::Denied,
        // El enlace existe, pero no aceptó esta petición corta.
        StatusCode::TOO_MANY_REQUESTS | StatusCode::RANGE_NOT_SATISFIABLE => SourceCheck::Unchecked,
        _ => SourceCheck::Unavailable,
    }
}

/// Manda el contenido: muchos servidores declaran mal el tipo.
pub fn recognize(kind: &str, head: &[u8]) -> SourceCheck {
    if head.is_empty() {
        return SourceCheck::Unavailable;
    }
    // Un video es binario. El final cortado de un texto no lo convierte en uno.
    let text = match std::str::from_utf8(head) {
        Ok(text) => text,
        Err(error) if error.error_len().is_none() => {
            std::str::from_utf8(&head[..error.valid_up_to()]).unwrap_or_default()
        }
        Err(_) => "",
    };
    let text = text.trim_start_matches('\u{feff}').trim_start();
    if text.starts_with("#EXTM3U") {
        let protected = text.contains("METHOD=SAMPLE-AES") || text.contains("com.widevine");
        return if protected {
            SourceCheck::Protected
        } else {
            SourceCheck::Hls
        };
    }
    if text.starts_with('<') && text.contains("<MPD") {
        return if text.contains("ContentProtection") {
            SourceCheck::Protected
        } else {
            SourceCheck::Dash
        };
    }
    let is_text = !text.is_empty() && !head.contains(&0);
    if is_text || kind.starts_with("text/html") || kind.starts_with("application/json") {
        return SourceCheck::Page;
    }
    SourceCheck::File
}

fn is_home(address: IpAddr) -> bool {
    match address.to_canonical() {
        IpAddr::V4(ip) => {
            let [first, second, ..] = ip.octets();
            ip.is_private()
                || ip.is_loopback()
                || ip.is_link_local()
                || ip.is_unspecified()
                || ip.is_broadcast()
                // Redes compartidas por el proveedor y redes privadas como Tailscale.
                || (first == 100 && (64..128).contains(&second))
        }
        IpAddr::V6(ip) => {
            ip.is_loopback()
                || ip.is_unspecified()
                || ip.is_unique_local()
                || ip.is_unicast_link_local()
        }
    }
}

#[cfg(test)]
mod tests {
    use std::io::{Read, Write};
    use std::net::TcpListener;
    use std::thread;

    use super::*;

    const VIDEO: &[u8] = b"\0\0\0\x20ftypisom\0\0\x02\0";

    /// Responde según la ruta, como harían distintos servidores.
    fn server() -> String {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let base = format!("http://{}", listener.local_addr().unwrap());
        thread::spawn(move || {
            for mut stream in listener.incoming().flatten() {
                let mut request = [0; 2048];
                let size = stream.read(&mut request).unwrap_or(0);
                let request = String::from_utf8_lossy(&request[..size]).to_ascii_lowercase();
                let path = request.split(' ').nth(1).unwrap_or("").to_owned();
                let (status, header, body): (_, _, &[u8]) = match path.as_str() {
                    "/video" => ("206 Partial Content", "", VIDEO),
                    "/salto" => ("302 Found", "Location: /video\r\n", b""),
                    "/bucle" => ("302 Found", "Location: /bucle\r\n", b""),
                    "/archivo" => ("302 Found", "Location: file:///etc/passwd\r\n", b""),
                    "/pagina" => ("200 OK", "", b"<!doctype html><p>Hola"),
                    "/clave" if request.contains("x-clave: 1") => ("200 OK", "", VIDEO),
                    "/clave" => ("403 Forbidden", "", b""),
                    _ => ("404 Not Found", "", b""),
                };
                let head = format!(
                    "HTTP/1.1 {status}\r\n{header}Content-Length: {}\r\nConnection: close\r\n\r\n",
                    body.len()
                );
                let _ = stream.write_all(&[head.as_bytes(), body].concat());
            }
        });
        base
    }

    fn check(base: &str, path: &str, headers: &[(&str, &str)], addon: &str) -> SourceCheck {
        let headers = headers
            .iter()
            .map(|(name, value)| ((*name).to_owned(), (*value).to_owned()))
            .collect();
        tauri::async_runtime::block_on(check_source(
            format!("{base}{path}"),
            headers,
            addon.to_owned(),
        ))
    }

    #[test]
    fn tells_videos_from_pages_and_dead_links() {
        let base = server();
        for (path, expected) in [
            ("/video", SourceCheck::File),
            ("/salto", SourceCheck::File),
            ("/bucle", SourceCheck::Unavailable),
            ("/archivo", SourceCheck::Unavailable),
            ("/pagina", SourceCheck::Page),
            ("/clave", SourceCheck::Denied),
            ("/no-existe", SourceCheck::Unavailable),
        ] {
            assert_eq!(check(&base, path, &[], &base), expected, "{path}");
        }
        let with_key = check(&base, "/clave", &[("X-Clave", "1")], &base);
        assert_eq!(with_key, SourceCheck::File);
    }

    #[test]
    fn leaves_the_home_network_alone() {
        let base = server();
        let addon = "https://addon.example/manifest.json";
        assert_eq!(check(&base, "/video", &[], addon), SourceCheck::Unchecked);
        for address in [
            "192.168.1.1",
            "10.0.0.1",
            "169.254.1.1",
            "::1",
            "fd00::1",
            "::ffff:10.0.0.1",
        ] {
            assert!(is_home(address.parse().unwrap()), "{address}");
        }
        for address in ["1.1.1.1", "100.128.0.1", "2606:4700::1111"] {
            assert!(!is_home(address.parse().unwrap()), "{address}");
        }
    }

    #[test]
    fn recognizes_lists_and_protection() {
        for (kind, body, expected) in [
            ("text/plain", "#EXTM3U\n#EXT-X-VERSION:3", SourceCheck::Hls),
            (
                "",
                "#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI=\"k\"",
                SourceCheck::Hls,
            ),
            (
                "",
                "#EXTM3U\n#EXT-X-KEY:METHOD=SAMPLE-AES",
                SourceCheck::Protected,
            ),
            ("", "<?xml version=\"1.0\"?>\n<MPD>", SourceCheck::Dash),
            ("", "<MPD><ContentProtection/>", SourceCheck::Protected),
            ("video/mp4", "<html>", SourceCheck::Page),
            ("application/json", "{}", SourceCheck::Page),
            ("video/mp4", "", SourceCheck::Unavailable),
        ] {
            assert_eq!(recognize(kind, body.as_bytes()), expected, "{body}");
        }
        assert_eq!(recognize("text/plain", VIDEO), SourceCheck::File);
    }
}
