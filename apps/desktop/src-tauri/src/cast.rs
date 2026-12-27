//! Envía el video a un Chromecast o a una tele con Google TV de la misma red.
//!
//! La tele reproduce por su cuenta y Orbit queda como control remoto. El
//! reproductor de la computadora no participa.

mod chromecast;
mod server;
mod wire;

use std::collections::HashMap;
use std::net::{IpAddr, SocketAddr};
use std::sync::Mutex;
use std::time::Duration;

use mdns_sd::{ResolvedService, ServiceDaemon, ServiceEvent};
use orbit_player::{PlayerEvent, PlayerState};
use reqwest::Client;
use serde::{Deserialize, Serialize};
use tauri::async_runtime::JoinHandle;
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::sync::mpsc::{unbounded_channel, UnboundedSender};
use tokio::time::{timeout_at, Instant};

use crate::media::MediaControls;
use crate::video::KeepAwake;

const SERVICE: &str = "_googlecast._tcp.local.";
const SEARCH: Duration = Duration::from_secs(4);
/// Primer bit de `ca` en su anuncio: tiene pantalla, no es solo una bocina.
const HAS_SCREEN: u32 = 1;

/// Mismos nombres que en apps/desktop/src/lib/backend.ts.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Tv {
    id: String,
    name: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Video {
    url: String,
    headers: HashMap<String, String>,
    /// Segundo desde el que empieza.
    start: f64,
    title: String,
    episode: Option<String>,
    image: Option<String>,
    subtitle: Option<Subtitle>,
}

#[derive(Debug, Clone, Deserialize)]
struct Subtitle {
    url: String,
    title: String,
    language: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum Order {
    Pause {
        paused: bool,
    },
    Seek {
        seconds: f64,
    },
    /// De 0 a 100.
    Volume {
        volume: f64,
    },
    Mute {
        muted: bool,
    },
    Stop,
}

struct Session {
    orders: UnboundedSender<Order>,
    task: JoinHandle<()>,
}

#[derive(Default)]
pub struct Cast {
    /// Solo se envía a teles que respondieron a la última búsqueda.
    found: Mutex<HashMap<String, SocketAddr>>,
    session: Mutex<Option<Session>>,
}

/// Las teles que respondan en unos segundos.
#[tauri::command]
pub async fn cast_find(cast: State<'_, Cast>) -> Result<Vec<Tv>, String> {
    let found = search().await.map_err(|error| {
        log::warn!("no se pudo buscar teles: {error}");
        "No se pudo buscar teles en tu red."
    })?;
    let mut tvs: Vec<Tv> = found.iter().map(|(tv, _)| tv.clone()).collect();
    tvs.sort_by(|a, b| a.name.cmp(&b.name));
    *cast.found.lock().unwrap() = found.into_iter().map(|(tv, at)| (tv.id, at)).collect();
    Ok(tvs)
}

async fn search() -> mdns_sd::Result<Vec<(Tv, SocketAddr)>> {
    let daemon = ServiceDaemon::new()?;
    let events = daemon.browse(SERVICE)?;
    let end = Instant::now() + SEARCH;
    let mut found: Vec<(Tv, SocketAddr)> = Vec::new();
    while let Ok(Ok(event)) = timeout_at(end, events.recv_async()).await {
        if let ServiceEvent::ServiceResolved(service) = event {
            if let Some((tv, at)) = read_tv(&service) {
                found.retain(|(known, _)| known.id != tv.id);
                found.push((tv, at));
            }
        }
    }
    let _ = daemon.shutdown();
    Ok(found)
}

fn read_tv(service: &ResolvedService) -> Option<(Tv, SocketAddr)> {
    let field = |name| service.txt_properties.get_property_val_str(name);
    let abilities: Option<u32> = field("ca").and_then(|value| value.parse().ok());
    if abilities.is_some_and(|abilities| abilities & HAS_SCREEN == 0) {
        return None;
    }
    let ip = service
        .addresses
        .iter()
        .map(mdns_sd::ScopedIp::to_ip_addr)
        .find(IpAddr::is_ipv4)?;
    let tv = Tv {
        id: service.fullname.clone(),
        name: field("fn").or(field("md")).unwrap_or("Chromecast").into(),
    };
    Some((tv, SocketAddr::new(ip, service.port)))
}

/// Lo que pase después llega a la interfaz con el evento `cast`.
#[tauri::command]
pub async fn cast_open(
    app: AppHandle,
    cast: State<'_, Cast>,
    client: State<'_, Client>,
    tv: String,
    video: Video,
) -> Result<(), String> {
    let address = cast.found.lock().unwrap().get(&tv).copied();
    let address = address.ok_or("Esa tele ya no aparece. Búscala de nuevo.")?;
    let client = client.inner().clone();
    let (orders, receiver) = unbounded_channel();
    let mut session = cast.session.lock().unwrap();
    // Cambiar de fuente: la sesión anterior se suelta sin apagar nada en la tele.
    if let Some(previous) = session.take() {
        previous.task.abort();
    }
    let task = tauri::async_runtime::spawn(async move {
        let report = |state: &PlayerState| {
            let state = state.clone();
            follow(&app, &state);
            emit(&app, &PlayerEvent::State { state });
        };
        let result = chromecast::play(address, &client, &video, receiver, report).await;
        follow(&app, &PlayerState::default());
        match result {
            Ok(chromecast::End::Finished) => emit(&app, &PlayerEvent::Ended),
            Ok(chromecast::End::Stopped) => {}
            Err(message) => emit(&app, &PlayerEvent::Failed { message }),
        }
    });
    *session = Some(Session { orders, task });
    Ok(())
}

#[tauri::command]
pub fn cast_order(cast: State<'_, Cast>, order: Order) {
    if let Some(session) = &*cast.session.lock().unwrap() {
        // Si ya terminó, la interfaz lo sabe por el evento.
        let _ = session.orders.send(order);
    }
}

/// Quita el video de la tele.
#[tauri::command]
pub fn cast_close(cast: State<'_, Cast>) {
    if let Some(session) = cast.session.lock().unwrap().take() {
        let _ = session.orders.send(Order::Stop);
    }
}

/// La computadora le pasa el video a la tele: tampoco puede dormirse.
fn follow(app: &AppHandle, state: &PlayerState) {
    app.state::<KeepAwake>().follow(state);
    app.state::<MediaControls>().follow(state);
}

fn emit(app: &AppHandle, event: &PlayerEvent) {
    if let Err(error) = app.emit("cast", event) {
        log::error!("no se pudo avisar a la interfaz: {error}");
    }
}

#[cfg(test)]
mod tests {
    use mdns_sd::ServiceInfo;

    use super::*;

    #[test]
    fn lists_screens_and_not_speakers() {
        let announced = |abilities: &str| {
            let fields = [("fn", "Sala"), ("md", "Chromecast"), ("ca", abilities)];
            ServiceInfo::new(SERVICE, "x", "x.local.", "192.168.1.9", 8009, &fields[..])
                .unwrap()
                .as_resolved_service()
        };
        let (tv, address) = read_tv(&announced("4101")).unwrap();
        assert_eq!(tv.name, "Sala");
        assert_eq!(address, "192.168.1.9:8009".parse().unwrap());
        assert!(read_tv(&announced("2052")).is_none());
    }
}
