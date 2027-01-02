use std::ffi::{c_char, c_int, c_void, CStr};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::thread;
use std::time::{Duration, Instant};

use libmpv2_sys as sys;
use url::Url;

use crate::handle::{error_text, Handle};
use crate::state::{parse_tracks, PlayerEvent, PlayerState, Status};
use crate::{Error, Result};

/// Cada cuánto se avisa, como mucho, del avance de la reproducción.
const POSITION_INTERVAL: Duration = Duration::from_millis(250);

type Listener = Box<dyn Fn(PlayerEvent) + Send + Sync>;

/// Lo que se va a reproducir.
#[derive(Debug, Clone, Default)]
pub struct Source {
    pub url: String,
    /// Cabeceras HTTP que la fuente exige.
    pub headers: Vec<(String, String)>,
    /// Segundo en el que empieza.
    pub start: f64,
    /// Códigos de idioma preferidos para el audio y los subtítulos.
    pub languages: Vec<String>,
    /// Los de los subtítulos. Vacío si son los mismos que los del audio.
    pub subtitle_languages: Vec<String>,
}

/// Lo que cada quien ajusta a su gusto.
#[derive(Debug, Clone, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Options {
    /// Decodificar con la tarjeta gráfica cuando se puede.
    pub hardware: bool,
    /// Color de la letra, como `#RRGGBB`.
    pub subtitle_color: String,
    /// Grosor del contorno. El normal de mpv es 3.
    pub subtitle_outline: f64,
    /// Opacidad de la caja negra detrás del texto, de 0 (sin caja) a 1.
    pub subtitle_background: f64,
}

struct Shared {
    handle: Arc<Handle>,
    state: Mutex<PlayerState>,
    listener: Listener,
}

pub struct Player {
    shared: Arc<Shared>,
}

impl Player {
    /// Crea un reproductor que dibuja mediante [`crate::RenderContext`].
    pub fn new(listener: impl Fn(PlayerEvent) + Send + Sync + 'static) -> Result<Self> {
        Self::with_options(&[("vo", "libmpv"), ("hwdec", "auto-safe")], listener)
    }

    /// Crea un reproductor que dibuja por su cuenta dentro de `window`, un `HWND`.
    #[cfg(windows)]
    pub fn in_window(
        window: isize,
        listener: impl Fn(PlayerEvent) + Send + Sync + 'static,
    ) -> Result<Self> {
        let window = window.to_string();
        let output = [
            ("wid", window.as_str()),
            ("vo", "gpu-next,gpu"),
            ("hwdec", "auto-safe"),
            // El ratón, el teclado y las teclas multimedia los atiende Orbit.
            ("input-cursor", "no"),
            ("input-vo-keyboard", "no"),
            ("cursor-autohide", "no"),
            ("media-controls", "no"),
        ];
        Self::with_options(&output, listener)
    }

    /// Crea un reproductor que decodifica sin pantalla ni sonido, para pruebas.
    pub fn headless(listener: impl Fn(PlayerEvent) + Send + Sync + 'static) -> Result<Self> {
        Self::with_options(&[("vo", "null"), ("ao", "null")], listener)
    }

    fn with_options(
        output: &[(&str, &str)],
        listener: impl Fn(PlayerEvent) + Send + Sync + 'static,
    ) -> Result<Self> {
        let handle = Handle::create()?;
        let common = [
            // Nada de la configuración de mpv del usuario, ni scripts, ni
            // programas externos.
            ("config", "no"),
            ("load-scripts", "no"),
            ("ytdl", "no"),
            ("terminal", "no"),
            // La interfaz es de Orbit.
            ("osc", "no"),
            ("osd-level", "0"),
            ("input-default-bindings", "no"),
            ("idle", "yes"),
            // No buscar archivos sueltos junto al video.
            ("sub-auto", "no"),
            // Con el audio en el idioma preferido no hacen falta.
            ("subs-with-matching-audio", "no"),
            ("audio-file-auto", "no"),
            ("cache", "yes"),
            ("demuxer-max-bytes", "150MiB"),
            ("demuxer-max-back-bytes", "50MiB"),
            ("network-timeout", "30"),
            // mpv no comprueba los certificados si no se le pide.
            ("tls-verify", "yes"),
            ("user-agent", concat!("Orbit/", env!("CARGO_PKG_VERSION"))),
        ];
        for (name, value) in common.iter().chain(output) {
            handle.set_option(name, value)?;
        }
        handle.initialize()?;
        // Con RUST_LOG=debug se ve todo lo que cuenta mpv.
        let detailed = log::log_enabled!(log::Level::Debug);
        handle.request_log(if detailed { "v" } else { "warn" })?;
        for (name, format) in [
            ("time-pos", sys::mpv_format_MPV_FORMAT_DOUBLE),
            ("duration", sys::mpv_format_MPV_FORMAT_DOUBLE),
            ("volume", sys::mpv_format_MPV_FORMAT_DOUBLE),
            ("pause", sys::mpv_format_MPV_FORMAT_FLAG),
            ("mute", sys::mpv_format_MPV_FORMAT_FLAG),
            ("paused-for-cache", sys::mpv_format_MPV_FORMAT_FLAG),
            ("track-list", sys::mpv_format_MPV_FORMAT_STRING),
        ] {
            handle.observe(name, format)?;
        }

        let shared = Arc::new(Shared {
            handle: Arc::new(handle),
            state: Mutex::default(),
            listener: Box::new(listener),
        });
        let for_events = Arc::clone(&shared);
        thread::Builder::new()
            .name("orbit-player".into())
            .spawn(move || event_loop(&for_events))
            .map_err(|_| Error::Create)?;
        Ok(Self { shared })
    }

    pub(crate) fn handle(&self) -> &Arc<Handle> {
        &self.shared.handle
    }

    pub fn state(&self) -> PlayerState {
        self.shared.lock().clone()
    }

    /// Sustituye lo que se esté reproduciendo.
    pub fn load(&self, source: &Source) -> Result<()> {
        let url = web_url(&source.url)?;
        let headers = source
            .headers
            .iter()
            .map(|(name, value)| header_field(name, value))
            .collect::<Result<Vec<_>>>()?;

        let handle = &self.shared.handle;
        handle.command(&["change-list", "http-header-fields", "clr", ""])?;
        for header in &headers {
            handle.command(&["change-list", "http-header-fields", "append", header])?;
        }
        // Una elección hecha para otro video no vale para este.
        handle.set_property("aid", "auto")?;
        handle.set_property("sid", "auto")?;
        let languages = source.languages.join(",");
        handle.set_property("alang", &languages)?;
        let subtitles = if source.subtitle_languages.is_empty() {
            languages
        } else {
            source.subtitle_languages.join(",")
        };
        handle.set_property("slang", &subtitles)?;
        let start = source.start.max(0.0);
        handle.set_property("start", &format!("{start:.3}"))?;
        handle.set_property("pause", "no")?;

        self.shared.update(|state| {
            *state = PlayerState {
                status: Status::Loading,
                position: start,
                volume: state.volume,
                muted: state.muted,
                ..PlayerState::default()
            };
        });
        handle.command(&["loadfile", url.as_str(), "replace"])
    }

    pub fn stop(&self) -> Result<()> {
        self.shared.handle.command(&["stop"])?;
        self.shared.update(|state| state.status = Status::Idle);
        Ok(())
    }

    pub fn set_paused(&self, paused: bool) -> Result<()> {
        self.set_flag("pause", paused)
    }

    pub fn seek(&self, seconds: f64) -> Result<()> {
        let target = format!("{:.3}", seconds.max(0.0));
        self.shared.handle.command(&["seek", &target, "absolute"])
    }

    pub fn set_volume(&self, volume: f64) -> Result<()> {
        let volume = format!("{:.1}", volume.clamp(0.0, 100.0));
        self.shared.handle.set_property("volume", &volume)
    }

    pub fn set_muted(&self, muted: bool) -> Result<()> {
        self.set_flag("mute", muted)
    }

    pub fn set_audio_track(&self, id: i64) -> Result<()> {
        self.shared.handle.set_property("aid", &id.to_string())
    }

    /// `None` apaga los subtítulos.
    pub fn set_subtitle_track(&self, id: Option<i64>) -> Result<()> {
        let id = id.map_or_else(|| "no".to_owned(), |id| id.to_string());
        self.shared.handle.set_property("sid", &id)
    }

    /// Descarga un subtítulo y lo activa. Espera a que termine la descarga.
    pub fn add_subtitle(&self, url: &str, title: &str, language: &str) -> Result<()> {
        let url = web_url(url)?;
        self.shared
            .handle
            .command(&["sub-add", url.as_str(), "select", title, language])
    }

    /// Segundos que se retrasan los subtítulos. Negativo los adelanta.
    pub fn set_subtitle_delay(&self, seconds: f64) -> Result<()> {
        let delay = format!("{:.2}", seconds.clamp(-600.0, 600.0));
        self.shared.handle.set_property("sub-delay", &delay)
    }

    /// Tamaño de los subtítulos, donde 1 es el normal.
    pub fn set_subtitle_scale(&self, scale: f64) -> Result<()> {
        let scale = format!("{:.2}", scale.clamp(0.5, 3.0));
        self.shared.handle.set_property("sub-scale", &scale)
    }

    /// Se queda puesto para los videos siguientes.
    pub fn configure(&self, options: &Options) -> Result<()> {
        let handle = &self.shared.handle;
        let hardware = if options.hardware { "auto-safe" } else { "no" };
        handle.set_property("hwdec", hardware)?;
        let color = hex_color(&options.subtitle_color).unwrap_or("#FFFFFF");
        handle.set_property("sub-color", color)?;
        let outline = format!("{:.1}", options.subtitle_outline.clamp(0.0, 10.0));
        handle.set_property("sub-border-size", &outline)?;
        // mpv dibuja una caja en cuanto el color de fondo deja de ser transparente.
        let alpha = (options.subtitle_background.clamp(0.0, 1.0) * 255.0).round() as u8;
        handle.set_property("sub-back-color", &format!("#{alpha:02X}000000"))?;
        // Desde mpv 0.38 la caja hay que pedirla. Las versiones de antes no
        // conocen la opción.
        let style = if alpha > 0 {
            "background-box"
        } else {
            "outline-and-shadow"
        };
        let _ = handle.set_property("sub-border-style", style);
        Ok(())
    }

    /// Altura de los subtítulos, donde 100 es el borde de abajo.
    pub fn set_subtitle_position(&self, percent: u32) -> Result<()> {
        self.shared
            .handle
            .set_property("sub-pos", &percent.min(100).to_string())
    }

    fn set_flag(&self, name: &str, value: bool) -> Result<()> {
        self.shared
            .handle
            .set_property(name, if value { "yes" } else { "no" })
    }
}

impl Drop for Player {
    fn drop(&mut self) {
        // Despierta al hilo de eventos para que termine y suelte mpv.
        let _ = self.shared.handle.command(&["quit"]);
    }
}

impl Shared {
    fn lock(&self) -> MutexGuard<'_, PlayerState> {
        self.state.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn update(&self, change: impl FnOnce(&mut PlayerState)) {
        let state = {
            let mut state = self.lock();
            change(&mut state);
            state.clone()
        };
        (self.listener)(PlayerEvent::State { state });
    }
}

/// Los Add-ons dan direcciones: solo se aceptan de la web, para que ninguno
/// pueda abrir archivos o dispositivos de la computadora.
fn web_url(text: &str) -> Result<Url> {
    let url = Url::parse(text).map_err(|_| Error::InvalidUrl)?;
    match url.scheme() {
        "http" | "https" if url.has_host() => Ok(url),
        _ => Err(Error::InvalidUrl),
    }
}

fn hex_color(text: &str) -> Option<&str> {
    let digits = text.strip_prefix('#')?;
    (digits.len() == 6 && digits.bytes().all(|byte| byte.is_ascii_hexdigit())).then_some(text)
}

fn header_field(name: &str, value: &str) -> Result<String> {
    let valid_name = !name.is_empty()
        && name
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || b"!#$%&'*+-.^_`|~".contains(&byte));
    if !valid_name || value.chars().any(char::is_control) {
        return Err(Error::InvalidHeader);
    }
    Ok(format!("{name}: {value}"))
}

fn event_loop(shared: &Shared) {
    let mut last_position = Instant::now();
    let mut last_error: Option<String> = None;
    loop {
        // SAFETY: este es el único hilo que espera eventos. El evento es válido
        // hasta la siguiente llamada.
        let event = unsafe { &*sys::mpv_wait_event(shared.handle.0, -1.0) };
        match event.event_id {
            sys::mpv_event_id_MPV_EVENT_SHUTDOWN => return,
            sys::mpv_event_id_MPV_EVENT_START_FILE => last_error = None,
            sys::mpv_event_id_MPV_EVENT_PLAYBACK_RESTART => {
                shared.update(|state| state.status = Status::Ready);
            }
            sys::mpv_event_id_MPV_EVENT_LOG_MESSAGE => {
                // SAFETY: mpv garantiza el tipo de `data` según el evento.
                let message = unsafe { &*event.data.cast::<sys::mpv_event_log_message>() };
                let line = unsafe { text(message.text) }.unwrap_or_default().trim();
                let source = unsafe { text(message.prefix) }.unwrap_or_default();
                if message.log_level <= sys::mpv_log_level_MPV_LOG_LEVEL_ERROR {
                    last_error = Some(line.to_owned());
                }
                let level = match message.log_level {
                    ..=sys::mpv_log_level_MPV_LOG_LEVEL_WARN => log::Level::Warn,
                    _ => log::Level::Debug,
                };
                log::log!(level, "mpv/{source}: {line}");
            }
            sys::mpv_event_id_MPV_EVENT_END_FILE => {
                // SAFETY: igual que arriba.
                let end = unsafe { &*event.data.cast::<sys::mpv_event_end_file>() };
                finish(shared, end, last_error.take());
            }
            sys::mpv_event_id_MPV_EVENT_PROPERTY_CHANGE => {
                // SAFETY: igual que arriba.
                let property = unsafe { &*event.data.cast::<sys::mpv_event_property>() };
                apply_property(shared, property, &mut last_position);
            }
            _ => {}
        }
    }
}

fn finish(shared: &Shared, end: &sys::mpv_event_end_file, last_error: Option<String>) {
    let event = match end.reason {
        sys::mpv_end_file_reason_MPV_END_FILE_REASON_EOF => PlayerEvent::Ended,
        sys::mpv_end_file_reason_MPV_END_FILE_REASON_ERROR => PlayerEvent::Failed {
            message: match last_error {
                Some(detail) => format!("{} ({detail})", error_text(end.error)),
                None => error_text(end.error),
            },
        },
        // Se detuvo a propósito o se cargó otro video.
        _ => return,
    };
    shared.update(|state| state.status = Status::Idle);
    (shared.listener)(event);
}

fn apply_property(
    shared: &Shared,
    property: &sys::mpv_event_property,
    last_position: &mut Instant,
) {
    // SAFETY: el nombre es siempre una cadena válida.
    let Some(name) = (unsafe { text(property.name) }) else {
        return;
    };
    // SAFETY: `format` indica el tipo de `data`; sin valor, es NONE.
    let number = || unsafe {
        (property.format == sys::mpv_format_MPV_FORMAT_DOUBLE).then(|| *property.data.cast::<f64>())
    };
    let flag = || unsafe {
        (property.format == sys::mpv_format_MPV_FORMAT_FLAG)
            .then(|| *property.data.cast::<c_int>() != 0)
    };
    match name {
        "time-pos" => {
            let Some(position) = number() else { return };
            if last_position.elapsed() < POSITION_INTERVAL {
                shared.lock().position = position;
                return;
            }
            *last_position = Instant::now();
            shared.update(|state| state.position = position);
        }
        "duration" => shared.update(|state| state.duration = number()),
        "volume" => {
            if let Some(volume) = number() {
                shared.update(|state| state.volume = volume);
            }
        }
        "pause" => shared.update(|state| state.paused = flag().unwrap_or(false)),
        "mute" => shared.update(|state| state.muted = flag().unwrap_or(false)),
        "paused-for-cache" => {
            shared.update(|state| state.buffering = flag().unwrap_or(false));
        }
        "track-list" if property.format == sys::mpv_format_MPV_FORMAT_STRING => {
            // SAFETY: con este formato, `data` apunta a una cadena.
            let json = unsafe { text(*property.data.cast::<*const c_char>()) };
            let tracks = parse_tracks(json.unwrap_or_default());
            shared.update(|state| state.tracks = tracks);
        }
        _ => {}
    }
}

/// SAFETY: `pointer` es nulo o una cadena C que vive al menos `'a`.
unsafe fn text<'a>(pointer: *const c_char) -> Option<&'a str> {
    if pointer.cast::<c_void>().is_null() {
        return None;
    }
    CStr::from_ptr(pointer).to_str().ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_only_web_addresses() {
        assert!(web_url("https://example.org/a b.mkv").is_ok());
        assert!(web_url("http://127.0.0.1:7000/v.mp4").is_ok());
        for blocked in [
            "file:///etc/passwd",
            "/etc/passwd",
            "av://lavfi:testsrc",
            "memory://#EXTM3U",
            "magnet:?xt=urn:btih:0",
            "",
        ] {
            assert!(web_url(blocked).is_err(), "{blocked}");
        }
    }

    #[test]
    fn rejects_headers_that_could_inject_others() {
        assert_eq!(
            header_field("Referer", "https://a.b").unwrap(),
            "Referer: https://a.b"
        );
        assert!(header_field("Referer", "a\r\nCookie: b").is_err());
        assert!(header_field("Mala cabecera", "a").is_err());
        assert!(header_field("", "a").is_err());
    }
}
