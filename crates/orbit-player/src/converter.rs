//! Convierte un video, mientras se ve, a lo que entiende cualquier navegador:
//! H.264 y AAC en MP4, con los subtítulos ya dibujados.

use std::sync::Arc;
use std::thread;

use libmpv2_sys as sys;

use crate::handle::Handle;
use crate::player::{header_field, text, web_url, COMMON};
use crate::{Error, Result, Source};

/// Los subtítulos que van dibujados en la imagen.
#[derive(Debug, Clone, PartialEq)]
pub enum Subtitle {
    /// Uno de los que trae el video.
    Track(i64),
    /// Uno aparte, con su dirección.
    Url(String),
}

#[derive(Debug, Clone, Default)]
pub struct Conversion {
    pub source: Source,
    /// `None` elige por los idiomas de `source`.
    pub audio: Option<i64>,
    /// `None` busca uno en los idiomas de `source`; sin idiomas, no pone ninguno.
    pub subtitle: Option<Subtitle>,
    /// Segundos que se retrasan los subtítulos.
    pub subtitle_delay: f64,
    /// Tamaño de los subtítulos, donde 1 es el normal.
    pub subtitle_scale: f64,
}

/// Una conversión en marcha. Se detiene al soltarla.
pub struct Converter {
    handle: Arc<Handle>,
}

impl Converter {
    /// Escribe el resultado en `port` de esta computadora, donde alguien tiene que
    /// estar escuchando. Avanza al ritmo en que se lea, y cierra al terminar.
    pub fn start(conversion: &Conversion, port: u16) -> Result<Self> {
        let source = &conversion.source;
        let url = web_url(&source.url)?;
        let handle = Handle::create()?;
        for (name, value) in COMMON {
            handle.set_option(name, value)?;
        }
        let output = format!("tcp://127.0.0.1:{port}");
        let start = format!("{:.3}", source.start.max(0.0));
        let languages = source.languages.join(",");
        let delay = format!("{:.2}", conversion.subtitle_delay.clamp(-600.0, 600.0));
        let scale = format!("{:.2}", conversion.subtitle_scale.clamp(0.5, 3.0));
        let options = [
            ("idle", "once"),
            ("o", output.as_str()),
            ("of", "mp4"),
            // En pedazos: se puede ver sin esperar a que termine.
            (
                "ofopts",
                "movflags=+frag_keyframe+empty_moov+default_base_moof",
            ),
            ("ovc", "libx264"),
            (
                "ovcopts",
                "preset=veryfast,crf=20,maxrate=16M,bufsize=16M,g=48",
            ),
            ("oac", "aac"),
            ("oacopts", "b=192k"),
            ("audio-channels", "stereo"),
            ("vf", "lavfi=[scale=-2:'min(ih,1080)',format=yuv420p]"),
            ("start", start.as_str()),
            ("alang", languages.as_str()),
            ("sub-delay", delay.as_str()),
            ("sub-scale", scale.as_str()),
        ];
        for (name, value) in options {
            handle.set_option(name, value)?;
        }
        if let Some(audio) = conversion.audio {
            handle.set_option("aid", &audio.to_string())?;
        }
        handle.initialize()?;
        handle.request_log("warn")?;
        for (name, value) in &source.headers {
            let header = header_field(name, value)?;
            handle.command(&["change-list", "http-header-fields", "append", &header])?;
        }
        match &conversion.subtitle {
            None if source.subtitle_languages.is_empty() => handle.set_property("sid", "no")?,
            None => {
                handle.set_property("subs-with-matching-audio", "yes")?;
                handle.set_property("slang", &source.subtitle_languages.join(","))?;
            }
            Some(Subtitle::Track(id)) => handle.set_property("sid", &id.to_string())?,
            Some(Subtitle::Url(url)) => {
                let url = web_url(url)?;
                // Los que se agregan a mano se eligen antes que los del video.
                handle.set_property("subs-with-matching-audio", "yes")?;
                handle.command(&["change-list", "sub-files", "append", url.as_str()])?;
            }
        }
        handle.command(&["loadfile", url.as_str()])?;

        let handle = Arc::new(handle);
        let working = Arc::clone(&handle);
        thread::Builder::new()
            .name("orbit-converter".into())
            .spawn(move || wait(&working))
            .map_err(|_| Error::Create)?;
        Ok(Self { handle })
    }
}

impl Drop for Converter {
    fn drop(&mut self) {
        let _ = self.handle.command(&["quit"]);
        // Cerrar mpv espera a que suelte la red: que no lo espere quien llama.
        let handle = Arc::clone(&self.handle);
        thread::spawn(move || drop(handle));
    }
}

/// Hasta que mpv termina. Con «idle=once», cierra solo al acabar el video.
fn wait(handle: &Handle) {
    loop {
        // SAFETY: este es el único hilo que espera eventos. El evento es válido
        // hasta la siguiente llamada.
        let event = unsafe { &*sys::mpv_wait_event(handle.0, -1.0) };
        match event.event_id {
            sys::mpv_event_id_MPV_EVENT_SHUTDOWN => return,
            sys::mpv_event_id_MPV_EVENT_LOG_MESSAGE => {
                // SAFETY: mpv garantiza el tipo de `data` según el evento.
                let message = unsafe { &*event.data.cast::<sys::mpv_event_log_message>() };
                let line = unsafe { text(message.text) }.unwrap_or_default().trim();
                let source = unsafe { text(message.prefix) }.unwrap_or_default();
                log::warn!("convertir/{source}: {line}");
            }
            _ => {}
        }
    }
}
