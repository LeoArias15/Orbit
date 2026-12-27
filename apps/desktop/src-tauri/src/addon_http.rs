//! Descarga los datos de los Add-ons.

use std::time::Duration;

use reqwest::{redirect, Client};
use serde_json::Value;
use tauri::State;

const TIMEOUT: Duration = Duration::from_secs(20);
/// Un catálogo normal ocupa menos de 1 MB.
const MAX_BYTES: usize = 16 * 1024 * 1024;

pub fn client() -> Client {
    Client::builder()
        .user_agent(concat!("Orbit/", env!("CARGO_PKG_VERSION")))
        .timeout(TIMEOUT)
        .redirect(redirect::Policy::limited(5))
        .build()
        .expect("la configuración del cliente HTTP es fija")
}

#[tauri::command]
pub async fn fetch_addon_json(client: State<'_, Client>, url: String) -> Result<Value, String> {
    fetch(&client, &url).await
}

pub async fn fetch(client: &Client, url: &str) -> Result<Value, String> {
    let mut response = client.get(url).send().await.map_err(|error| {
        log::warn!("{error:?}");
        if error.is_timeout() {
            "El Add-on tardó demasiado en responder."
        } else if error.is_builder() {
            "La dirección del Add-on no es válida."
        } else {
            "No se pudo conectar con el Add-on."
        }
    })?;
    if !response.status().is_success() {
        return Err(format!(
            "El Add-on respondió con un error ({}).",
            response.status().as_u16()
        ));
    }
    let mut body = Vec::new();
    while let Some(chunk) = response
        .chunk()
        .await
        .map_err(|_| "Se cortó la conexión con el Add-on.")?
    {
        if body.len() + chunk.len() > MAX_BYTES {
            return Err("La respuesta del Add-on es demasiado grande.".into());
        }
        body.extend_from_slice(&chunk);
    }
    serde_json::from_slice(&body)
        .map_err(|_| "Ese enlace no devuelve los datos de un Add-on.".into())
}
