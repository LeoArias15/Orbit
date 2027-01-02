//! Controles de Windows: el panel que sale junto al volumen y las teclas multimedia.

use std::time::{Duration, Instant};

use orbit_player::{PlayerState, Status};
use tauri::{AppHandle, Manager};
use tokio::sync::mpsc::{unbounded_channel, UnboundedReceiver, UnboundedSender};
use windows::core::{factory, Ref, Result, HSTRING};
use windows::Foundation::{TimeSpan, TypedEventHandler, Uri};
use windows::Media::{
    MediaPlaybackStatus, MediaPlaybackType, PlaybackPositionChangeRequestedEventArgs,
    SystemMediaTransportControls, SystemMediaTransportControlsButton,
    SystemMediaTransportControlsButtonPressedEventArgs,
    SystemMediaTransportControlsTimelineProperties,
};
use windows::Storage::Streams::RandomAccessStreamReference;
use windows::Win32::Foundation::HWND;
use windows::Win32::System::WinRT::ISystemMediaTransportControlsInterop;

use super::{send, Change, Clock, Order, Video};

/// Windows calcula el avance por su cuenta. Basta con corregirlo de vez en cuando.
const TIMELINE_INTERVAL: Duration = Duration::from_secs(5);

pub struct MediaControls(Option<UnboundedSender<Change>>);

impl MediaControls {
    /// Se llama en el hilo de la ventana, que es donde Windows los da.
    pub fn new(app: &AppHandle) -> std::result::Result<Self, Box<dyn std::error::Error>> {
        let window = app.get_webview_window("main").ok_or("falta la ventana")?;
        let controls = match connect(app, window.hwnd()?) {
            Ok(controls) => controls,
            Err(error) => {
                log::warn!("sin controles del sistema: {error}");
                return Ok(Self(None));
            }
        };
        let (sender, receiver) = unbounded_channel();
        std::thread::Builder::new()
            .name("orbit-media".into())
            .spawn(move || serve(&controls, receiver))?;
        Ok(Self(Some(sender)))
    }

    pub fn follow(&self, state: &PlayerState) {
        self.change(Change::State(state.clone()));
    }

    pub(super) fn change(&self, change: Change) {
        if let Some(sender) = &self.0 {
            let _ = sender.send(change);
        }
    }
}

fn connect(app: &AppHandle, window: HWND) -> Result<SystemMediaTransportControls> {
    let interop = factory::<SystemMediaTransportControls, ISystemMediaTransportControlsInterop>()?;
    // SAFETY: la ventana existe mientras Orbit está abierto.
    let controls: SystemMediaTransportControls = unsafe { interop.GetForWindow(window)? };
    controls.SetIsEnabled(false)?;
    controls.SetIsPlayEnabled(true)?;
    controls.SetIsPauseEnabled(true)?;
    controls.SetIsStopEnabled(true)?;
    controls.SetIsFastForwardEnabled(true)?;
    controls.SetIsRewindEnabled(true)?;

    let handle = app.clone();
    controls.ButtonPressed(&TypedEventHandler::new(
        move |_, args: Ref<SystemMediaTransportControlsButtonPressedEventArgs>| {
            if let Some(order) = order(args.ok()?.Button()?) {
                send(&handle, order);
            }
            Ok(())
        },
    ))?;
    let handle = app.clone();
    controls.PlaybackPositionChangeRequested(&TypedEventHandler::new(
        move |_, args: Ref<PlaybackPositionChangeRequestedEventArgs>| {
            let seconds = seconds(args.ok()?.RequestedPlaybackPosition()?);
            send(&handle, Order::Seek { seconds });
            Ok(())
        },
    ))?;
    Ok(controls)
}

fn order(button: SystemMediaTransportControlsButton) -> Option<Order> {
    Some(match button {
        SystemMediaTransportControlsButton::Play => Order::Play,
        SystemMediaTransportControlsButton::Pause => Order::Pause,
        SystemMediaTransportControlsButton::Stop => Order::Stop,
        SystemMediaTransportControlsButton::Next => Order::Next,
        SystemMediaTransportControlsButton::FastForward => Order::Skip { seconds: 10.0 },
        SystemMediaTransportControlsButton::Rewind => Order::Skip { seconds: -10.0 },
        _ => return None,
    })
}

fn serve(controls: &SystemMediaTransportControls, mut changes: UnboundedReceiver<Change>) {
    let mut shown = Shown::default();
    while let Some(change) = changes.blocking_recv() {
        if let Err(error) = shown.apply(controls, change) {
            log::warn!("controles del sistema: {error}");
        }
    }
}

#[derive(Default)]
struct Shown {
    open: bool,
    status: MediaPlaybackStatus,
    duration: Option<f64>,
    clock: Clock,
    timeline: Option<Instant>,
}

impl Shown {
    fn apply(&mut self, controls: &SystemMediaTransportControls, change: Change) -> Result<()> {
        let state = match change {
            Change::Video(video) => {
                self.open = video.is_some();
                self.timeline = None;
                controls.SetIsEnabled(self.open)?;
                let has_next = video.as_ref().is_some_and(|video| video.has_next);
                controls.SetIsNextEnabled(has_next)?;
                return describe(controls, video.as_ref());
            }
            Change::State(state) => state,
        };
        if !self.open {
            return Ok(());
        }
        let status = status(&state);
        if status != self.status {
            controls.SetPlaybackStatus(status)?;
        }
        let playing = state.status == Status::Ready && !state.paused && !state.buffering;
        let now = Instant::now();
        let jumped = self.clock.jumped(state.position, playing, now);
        let old = self
            .timeline
            .is_none_or(|sent| now.duration_since(sent) >= TIMELINE_INTERVAL);
        if jumped || old || status != self.status || state.duration != self.duration {
            self.timeline = Some(now);
            controls.UpdateTimelineProperties(&timeline(&state)?)?;
        }
        self.status = status;
        self.duration = state.duration;
        Ok(())
    }
}

fn describe(controls: &SystemMediaTransportControls, video: Option<&Video>) -> Result<()> {
    let display = controls.DisplayUpdater()?;
    display.ClearAll()?;
    if let Some(video) = video {
        display.SetType(MediaPlaybackType::Video)?;
        let (title, subtitle) = match &video.episode {
            Some(episode) => (episode.as_str(), video.title.as_str()),
            None => (video.title.as_str(), ""),
        };
        let text = display.VideoProperties()?;
        text.SetTitle(&HSTRING::from(title))?;
        text.SetSubtitle(&HSTRING::from(subtitle))?;
        // La imagen la dan los Add-ons, y la abre Windows: que sea de la web.
        let image = video
            .image
            .as_ref()
            .filter(|image| image.starts_with("https://"))
            .and_then(|image| Uri::CreateUri(&HSTRING::from(image)).ok());
        if let Some(image) = image {
            display.SetThumbnail(&RandomAccessStreamReference::CreateFromUri(&image)?)?;
        }
    }
    display.Update()
}

fn status(state: &PlayerState) -> MediaPlaybackStatus {
    match (state.status, state.paused) {
        (Status::Idle, _) => MediaPlaybackStatus::Stopped,
        (Status::Loading, _) => MediaPlaybackStatus::Changing,
        (Status::Ready, true) => MediaPlaybackStatus::Paused,
        (Status::Ready, false) => MediaPlaybackStatus::Playing,
    }
}

fn timeline(state: &PlayerState) -> Result<SystemMediaTransportControlsTimelineProperties> {
    let timeline = SystemMediaTransportControlsTimelineProperties::new()?;
    let end = span(state.duration.unwrap_or(0.0));
    timeline.SetStartTime(span(0.0))?;
    timeline.SetMinSeekTime(span(0.0))?;
    timeline.SetEndTime(end)?;
    timeline.SetMaxSeekTime(end)?;
    timeline.SetPosition(span(state.position))?;
    Ok(timeline)
}

/// Windows cuenta en décimas de microsegundo.
#[allow(clippy::cast_possible_truncation)]
fn span(seconds: f64) -> TimeSpan {
    TimeSpan {
        Duration: (seconds * 1e7) as i64,
    }
}

#[allow(clippy::cast_precision_loss)]
fn seconds(span: TimeSpan) -> f64 {
    span.Duration as f64 / 1e7
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn converts_times_both_ways() {
        assert_eq!(span(2.5).Duration, 25_000_000);
        assert!((seconds(span(61.25)) - 61.25).abs() < 1e-6);
    }
}
