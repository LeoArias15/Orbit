//! Controles del sistema (MPRIS): las teclas multimedia, los audífonos y el panel
//! de Ubuntu manejan el video que está puesto.
//!
//! Las órdenes van a la interfaz, que ya sabe pausar, adelantar y pasar de
//! episodio. Sin D-Bus, Orbit funciona igual y sin estos controles.

use std::time::Instant;

use mpris_server::{Metadata, PlaybackStatus, Player, Time, TrackId};
use orbit_player::{PlayerState, Status};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::runtime;
use tokio::sync::mpsc::{unbounded_channel, UnboundedReceiver, UnboundedSender};
use tokio::task::LocalSet;

/// Segundos de diferencia con lo esperado que ya son un salto.
const JUMP: f64 = 1.5;
const TRACK: &str = "/io/github/leoarias15/orbit/video";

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

pub struct MediaControls(UnboundedSender<Change>);

impl MediaControls {
    pub fn new(app: &AppHandle) -> std::io::Result<Self> {
        let (sender, receiver) = unbounded_channel();
        let app = app.clone();
        std::thread::Builder::new()
            .name("orbit-media".into())
            .spawn(move || {
                let served = runtime::Builder::new_current_thread()
                    .enable_all()
                    .build()
                    .map_err(|error| error.to_string())
                    .and_then(|runtime| {
                        LocalSet::new()
                            .block_on(&runtime, serve(app, receiver))
                            .map_err(|error| error.to_string())
                    });
                if let Err(error) = served {
                    log::warn!("sin controles del sistema: {error}");
                }
            })?;
        Ok(Self(sender))
    }

    /// Si el hilo terminó por falta de D-Bus, no hay a quién avisar.
    pub fn follow(&self, state: &PlayerState) {
        let _ = self.0.send(Change::State(state.clone()));
    }
}

/// `None` cuando se cierra el reproductor.
#[tauri::command]
pub fn media_show(controls: State<'_, MediaControls>, video: Option<Video>) {
    let _ = controls.0.send(Change::Video(video));
}

async fn serve(
    app: AppHandle,
    mut changes: UnboundedReceiver<Change>,
) -> mpris_server::zbus::Result<()> {
    let player = Player::builder("orbit")
        .identity("Orbit")
        .desktop_entry("Orbit")
        .can_raise(true)
        .build()
        .await?;
    connect(&player, &app);
    tokio::task::spawn_local(player.run());

    let mut video: Option<Video> = None;
    let mut state = PlayerState::default();
    let mut clock = Clock::default();
    while let Some(change) = changes.recv().await {
        match change {
            Change::Video(shown) => {
                video = shown;
                let open = video.is_some();
                player.set_can_play(open).await?;
                player.set_can_pause(open).await?;
                let has_next = video.as_ref().is_some_and(|video| video.has_next);
                player.set_can_go_next(has_next).await?;
            }
            Change::State(changed) => state = changed,
        }
        let duration = state.duration.filter(|_| video.is_some());
        let position = Time::from_micros(micros(state.position));
        player.set_position(position);
        player.set_can_seek(duration.is_some()).await?;
        player
            .set_metadata(metadata(video.as_ref(), duration))
            .await?;
        player.set_volume(state.volume / 100.0).await?;
        let open = video.is_some() && state.status != Status::Idle;
        player
            .set_playback_status(status(open, state.paused))
            .await?;
        let playing = state.status == Status::Ready && !state.paused && !state.buffering;
        if clock.jumped(state.position, playing, Instant::now()) {
            player.seeked(position).await?;
        }
    }
    Ok(())
}

fn connect(player: &Player, app: &AppHandle) {
    let send = |app: &AppHandle, order: Order| {
        if let Err(error) = app.emit("media", order) {
            log::error!("no se pudo avisar a la interfaz: {error}");
        }
    };
    let on = |order: Order| {
        let app = app.clone();
        move |_: &Player| send(&app, order)
    };
    player.connect_play(on(Order::Play));
    player.connect_pause(on(Order::Pause));
    player.connect_play_pause(on(Order::Toggle));
    player.connect_stop(on(Order::Stop));
    player.connect_next(on(Order::Next));
    let handle = app.clone();
    player.connect_seek(move |_, offset| {
        let seconds = seconds(offset);
        send(&handle, Order::Skip { seconds });
    });
    let handle = app.clone();
    player.connect_set_position(move |_, _, position| {
        let seconds = seconds(position);
        send(&handle, Order::Seek { seconds });
    });
    let handle = app.clone();
    player.connect_set_volume(move |_, volume| {
        let volume = (volume * 100.0).clamp(0.0, 100.0);
        send(&handle, Order::Volume { volume });
    });
    let handle = app.clone();
    player.connect_raise(move |_| {
        if let Some(window) = handle.get_webview_window("main") {
            let _ = window.unminimize();
            let _ = window.set_focus();
        }
    });
}

fn status(open: bool, paused: bool) -> PlaybackStatus {
    match (open, paused) {
        (false, _) => PlaybackStatus::Stopped,
        (true, true) => PlaybackStatus::Paused,
        (true, false) => PlaybackStatus::Playing,
    }
}

fn metadata(video: Option<&Video>, duration: Option<f64>) -> Metadata {
    let mut metadata = Metadata::new();
    let Some(video) = video else { return metadata };
    metadata.set_trackid(TrackId::try_from(TRACK).ok());
    metadata.set_length(duration.map(|duration| Time::from_micros(micros(duration))));
    // El panel pone el título arriba y al «artista» debajo.
    match &video.episode {
        Some(episode) => {
            metadata.set_title(Some(episode));
            metadata.set_artist(Some([&video.title]));
        }
        None => metadata.set_title(Some(&video.title)),
    }
    // La imagen la dan los Add-ons, y la abre el escritorio: que sea de la web.
    let image = video
        .image
        .as_ref()
        .filter(|image| image.starts_with("https://"));
    metadata.set_art_url(image.map(String::as_str));
    metadata
}

#[allow(clippy::cast_possible_truncation)]
fn micros(seconds: f64) -> i64 {
    (seconds * 1e6) as i64
}

#[allow(clippy::cast_precision_loss)]
fn seconds(time: Time) -> f64 {
    time.as_micros() as f64 / 1e6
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

    fn video(episode: Option<&str>, image: &str) -> Video {
        Video {
            title: "Cosmos".into(),
            episode: episode.map(Into::into),
            image: Some(image.into()),
            has_next: false,
        }
    }

    #[test]
    fn shows_the_episode_above_its_series() {
        let shown = metadata(
            Some(&video(Some("El origen"), "https://a.org/p.jpg")),
            Some(2.5),
        );
        assert_eq!(shown.title(), Some("El origen"));
        assert_eq!(shown.artist(), Some(vec!["Cosmos".into()]));
        assert_eq!(shown.length(), Some(Time::from_millis(2500)));
        assert!(shown.art_url().is_some());

        let movie = metadata(Some(&video(None, "file:///etc/passwd")), None);
        assert_eq!(movie.title(), Some("Cosmos"));
        assert_eq!(movie.artist(), None);
        assert!(movie.art_url().is_none());
        assert!(metadata(None, Some(2.5)).title().is_none());
    }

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
