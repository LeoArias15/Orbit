//! Pregunta a TMDB qué hay en cada plataforma.
//!
//! La clave se pone al compilar, con la variable `TMDB_API_KEY`: no está en el
//! código ni llega a la interfaz. Sin ella, Orbit no muestra las plataformas.

use std::collections::BTreeMap;

use reqwest::{Client, RequestBuilder, Url};
use serde_json::Value;
use tauri::State;

const API: &str = "https://api.themoviedb.org/3/";

fn key() -> Option<&'static str> {
    option_env!("TMDB_API_KEY")
        .map(str::trim)
        .filter(|key| !key.is_empty())
}

/// Las pruebas en desarrollo usan un servidor propio.
fn api() -> String {
    if cfg!(debug_assertions) {
        if let Ok(url) = std::env::var("ORBIT_TMDB_URL") {
            return url;
        }
    }
    API.into()
}

#[tauri::command]
pub fn tmdb_ready() -> bool {
    key().is_some()
}

#[tauri::command]
pub async fn tmdb_get(
    client: State<'_, Client>,
    path: String,
    params: BTreeMap<String, String>,
) -> Result<Value, String> {
    let key = key().ok_or("Esta versión de Orbit no trae la clave de TMDB.")?;
    if !is_allowed(&path) {
        return Err("Orbit no pide eso a TMDB.".into());
    }
    let url = Url::parse_with_params(&format!("{}{path}", api()), &params)
        .map_err(|error| error.to_string())?;
    // La clave va en la dirección: hay que quitarla de los errores.
    let response = authorized(client.get(url), key)
        .send()
        .await
        .map_err(|error| {
            log::warn!("TMDB: {:?}", error.without_url());
            "No se pudo conectar con TMDB."
        })?;
    let status = response.status().as_u16();
    match status {
        200 => response
            .json()
            .await
            .map_err(|_| "La respuesta de TMDB no se entiende.".into()),
        401 => Err("TMDB no acepta la clave de esta versión de Orbit.".into()),
        429 => Err("TMDB pide esperar un momento. Inténtalo de nuevo.".into()),
        _ => Err(format!("TMDB respondió con un error ({status}).")),
    }
}

/// TMDB da dos: una clave corta, que va en la dirección, y un token largo.
fn authorized(request: RequestBuilder, key: &str) -> RequestBuilder {
    if key.starts_with("ey") {
        request.bearer_auth(key)
    } else {
        request.query(&[("api_key", key)])
    }
}

/// Solo lo que usa `packages/platforms`.
fn is_allowed(path: &str) -> bool {
    let parts: Vec<_> = path.split('/').collect();
    match parts[..] {
        ["watch", "providers", "regions"] | ["search", "keyword"] => true,
        ["watch", "providers", kind] | ["discover", kind] => is_kind(kind),
        [kind, id, "external_ids"] => is_kind(kind) && is_number(id),
        [kind, id, "watch", "providers"] => is_kind(kind) && is_number(id),
        ["search", "movie"] => true,
        ["movie", id] => is_number(id),
        ["find", id] => id.strip_prefix("tt").is_some_and(is_number),
        _ => false,
    }
}

fn is_kind(kind: &str) -> bool {
    matches!(kind, "movie" | "tv")
}

fn is_number(text: &str) -> bool {
    !text.is_empty() && text.bytes().all(|byte| byte.is_ascii_digit())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn asks_only_for_what_the_interface_needs() {
        for path in [
            "watch/providers/movie",
            "watch/providers/regions",
            "search/keyword",
            "discover/tv",
            "movie/550/external_ids",
            "tv/1399/watch/providers",
            "find/tt0137523",
            "search/movie",
            "movie/550",
        ] {
            assert!(is_allowed(path), "{path}");
        }
        for path in [
            "account",
            "tv/550",
            "movie/..",
            "search/multi",
            "movie/../external_ids",
            "discover/movie?x=1",
            "movie//external_ids",
            "find/nm0000001",
        ] {
            assert!(!is_allowed(path), "{path}");
        }
    }

    #[test]
    fn a_token_never_goes_in_the_address() {
        let build = |key| {
            authorized(Client::new().get(API), key)
                .build()
                .unwrap()
                .url()
                .query()
                .map(str::to_owned)
        };
        assert_eq!(build("eyJtoken"), None);
        assert_eq!(build("abc"), Some("api_key=abc".into()));
    }
}
