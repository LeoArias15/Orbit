//! Abre páginas web en el navegador de la persona.

use gtk::prelude::*;
use reqwest::Url;
use tauri::WebviewWindow;

/// Las direcciones vienen de los Add-ons: solo se abren páginas seguras, nunca
/// archivos ni otros programas.
#[tauri::command]
pub fn open_link(window: WebviewWindow, url: String) -> Result<(), String> {
    let page = web_page(&url).ok_or("Orbit solo abre páginas web seguras.")?;
    let window = window.gtk_window().map_err(|error| error.to_string())?;
    gtk::show_uri_on_window(
        Some(window.upcast_ref::<gtk::Window>()),
        page.as_str(),
        gtk::current_event_time(),
    )
    .map_err(|error| {
        log::warn!("no se abrió el navegador: {error}");
        "No se pudo abrir tu navegador.".into()
    })
}

fn web_page(url: &str) -> Option<Url> {
    Url::parse(url)
        .ok()
        .filter(|url| url.scheme() == "https" && url.has_host())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn opens_only_secure_pages() {
        assert!(web_page("https://www.netflix.com/title/1").is_some());
        for url in [
            "http://a.org/",
            "file:///etc/passwd",
            "magnet:?xt=urn:btih:1",
            "stremio:///detail",
            "nada",
        ] {
            assert!(web_page(url).is_none(), "{url}");
        }
    }
}
