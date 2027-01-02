//! Abre páginas web en el navegador de la persona.

#[cfg(target_os = "linux")]
use gtk::prelude::*;
use reqwest::Url;
use tauri::WebviewWindow;

/// Las direcciones vienen de los Add-ons: solo se abren páginas seguras, nunca
/// archivos ni otros programas.
#[tauri::command]
pub fn open_link(window: WebviewWindow, url: String) -> Result<(), String> {
    let page = web_page(&url).ok_or("Orbit solo abre páginas web seguras.")?;
    open(&window, page.as_str()).map_err(|error| {
        log::warn!("no se abrió el navegador: {error}");
        "No se pudo abrir tu navegador.".into()
    })
}

#[cfg(target_os = "linux")]
fn open(window: &WebviewWindow, page: &str) -> Result<(), String> {
    let window = window.gtk_window().map_err(|error| error.to_string())?;
    gtk::show_uri_on_window(
        Some(window.upcast_ref::<gtk::Window>()),
        page,
        gtk::current_event_time(),
    )
    .map_err(|error| error.to_string())
}

#[cfg(windows)]
fn open(_window: &WebviewWindow, page: &str) -> Result<(), String> {
    use windows::core::{w, HSTRING};
    use windows::Win32::UI::{Shell::ShellExecuteW, WindowsAndMessaging::SW_SHOWNORMAL};

    let page = HSTRING::from(page);
    // SAFETY: las cadenas viven durante la llamada.
    let answer = unsafe { ShellExecuteW(None, w!("open"), &page, None, None, SW_SHOWNORMAL) };
    // Por herencia de Windows 3.1, más de 32 es que se abrió.
    match answer.0 as isize {
        33.. => Ok(()),
        code => Err(format!("ShellExecute respondió {code}")),
    }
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
