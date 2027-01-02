//! Controles del sistema: las teclas multimedia, los audífonos y el panel de
//! Ubuntu o de Windows manejan el video que está puesto.
//!
//! Las órdenes van a la interfaz, que ya sabe pausar, adelantar y pasar de
//! episodio. Si el sistema no los ofrece, Orbit funciona igual y sin ellos.

#[cfg_attr(target_os = "linux", path = "media/linux.rs")]
#[cfg_attr(windows, path = "media/windows.rs")]
mod system;

use std::time::Instant;

use orbit_player::PlayerState;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, State};

pub use system::MediaControls;

/// Segundos de diferencia con lo esperado que ya son un salto.
const JUMP: f64 = 1.5;
/// Lo que se enseña en el panel del sistema.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Video {
    title: String,
    episode: Option<String>,
    image: Option<String>,
    has_next: bool,
}

/// Mismos nombres que en apps/desktop/src/lib/backend.ts.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(tag = "type", rename_all = "camelCase")]
#[cfg_attr(windows, allow(dead_code))]
enum Order {
    Play,
    Pause,
    Toggle,
    Stop,
    Next,
    /// Segundos desde donde va. Negativo retrocede.
    Skip {
        seconds: f64,
    },
    Seek {
        seconds: f64,
    },
    /// De 0 a 100.
    Volume {
        volume: f64,
    },
}

enum Change {
    Video(Option<Video>),
    State(PlayerState),
}

fn send(app: &AppHandle, order: Order) {
    if let Err(error) = app.emit("media", order) {
        log::error!("no se pudo avisar a la interfaz: {error}");
    }
}

/// `None` cuando se cierra el reproductor.
#[tauri::command]
pub fn media_show(controls: State<'_, MediaControls>, video: Option<Video>) {
    controls.change(Change::Video(video));
}

/// El escritorio calcula el avance por su cuenta: solo hay que avisarle de los saltos.
#[derive(Default)]
struct Clock {
    last: Option<(f64, bool, Instant)>,
}

impl Clock {
    fn jumped(&mut self, position: f64, playing: bool, now: Instant) -> bool {
        let jumped = self.last.is_some_and(|(before, was_playing, at)| {
            let passed = now.duration_since(at).as_secs_f64();
            let latest = if was_playing { before + passed } else { before };
            position < before - JUMP || position > latest + JUMP
        });
        self.last = Some((position, playing, now));
        jumped
    }
}

#[cfg(test)]
mod tests {
    use std::time::Duration;

    use super::*;

    #[test]
    fn tells_jumps_from_normal_playback() {
        let start = Instant::now();
        let at = |seconds| start + Duration::from_secs(seconds);
        let mut clock = Clock::default();
        assert!(!clock.jumped(100.0, true, at(0)));
        assert!(!clock.jumped(110.0, true, at(10)));
        assert!(clock.jumped(130.0, true, at(10)));
        assert!(clock.jumped(100.0, false, at(11)));
        assert!(!clock.jumped(100.0, true, at(60)));
        // Se quedó cargando: va más despacio, pero no saltó.
        assert!(!clock.jumped(101.0, true, at(70)));
    }
}
