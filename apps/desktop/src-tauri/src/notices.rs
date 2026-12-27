//! Avisa de los episodios nuevos con Orbit cerrado.
//!
//! Mientras está abierta, Orbit anota en `followed.json` qué series se siguen y
//! dónde preguntar por ellas. Un temporizador de systemd ejecuta `orbit --avisos`
//! cada pocas horas: pregunta a los mismos Add-ons, avisa de lo que salió y termina.

use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::Duration;

use chrono::{DateTime, Local, NaiveTime, TimeZone, Utc};
use gtk::glib;
use reqwest::Client;
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::{AppHandle, Manager};
use zbus::export::ordered_stream::OrderedStreamExt;

use crate::{addon_http, library_file};

pub const ARG: &str = "--avisos";
const TIMER: &str = "orbit-avisos.timer";
/// El aviso solo responde al clic mientras el proceso sigue vivo. El temporizador
/// vuelve a las 3 horas, y no debe encontrarlo abierto.
const WAIT_FOR_CLICK: Duration = Duration::from_secs(2 * 60 * 60);

/// Mismos nombres que en apps/desktop/src/lib/backend.ts.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Followed {
    key: String,
    name: String,
    /// Dónde está su ficha, en el orden en que se pregunta.
    urls: Vec<String>,
    since: Option<DateTime<Utc>>,
    /// Episodios que ya se empezaron.
    seen: HashSet<String>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct Settings {
    notify_episodes: Option<bool>,
    episodes_seen_at: Option<DateTime<Utc>>,
    locale: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
struct Episode {
    id: String,
    season: Option<f64>,
    episode: Option<f64>,
    released: Option<DateTime<Utc>>,
}

#[derive(Debug, PartialEq)]
struct Notice {
    title: String,
    text: String,
}

/// Hasta cuándo se avisó de cada serie.
type Told = HashMap<String, DateTime<Utc>>;

#[tauri::command(async)]
pub fn save_followed(app: AppHandle, shows: Vec<Followed>) -> Result<(), String> {
    let folder = app
        .path()
        .app_data_dir()
        .map_err(|error| error.to_string())?;
    let json = serde_json::to_string(&shows).map_err(|error| error.to_string())?;
    library_file::write(&folder.join("followed.json"), &json).map_err(|error| error.to_string())
}

/// Enciende el temporizador que trae el instalador. En desarrollo no existe.
pub fn enable_timer() {
    if !Path::new("/usr/lib/systemd/user").join(TIMER).exists() {
        return;
    }
    std::thread::spawn(|| {
        let enabled = Command::new("systemctl")
            .args(["--user", "enable", "--now", "--quiet", TIMER])
            .status();
        if !enabled.as_ref().is_ok_and(|status| status.success()) {
            log::warn!("sin avisos con Orbit cerrado: {enabled:?}");
        }
    });
}

/// Lo que hace `orbit --avisos`.
pub fn run() -> Result<(), String> {
    let folder = glib::user_data_dir().join("io.github.leoarias15.orbit");
    tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .map_err(|error| error.to_string())?
        .block_on(check(&folder))
}

async fn check(folder: &Path) -> Result<(), String> {
    let settings: Settings = read(folder.join("settings.json")).unwrap_or_default();
    let shows: Vec<Followed> = read(folder.join("followed.json")).unwrap_or_default();
    if settings.notify_episodes == Some(false) || shows.is_empty() {
        return Ok(());
    }
    let path = folder.join("notices.json");
    let mut told: Told = read(path.clone()).unwrap_or_default();
    told.retain(|key, _| shows.iter().any(|show| show.key == *key));

    let client = addon_http::client();
    let now = Utc::now();
    let mut notices = Vec::new();
    for show in &shows {
        // Sin respuesta no se da por revisada: se intenta la próxima vez.
        let Some(episodes) = episodes(&client, show).await else {
            continue;
        };
        let since = [
            show.since,
            settings.episodes_seen_at,
            told.get(&show.key).copied(),
        ]
        .into_iter()
        .flatten()
        .max()
        .unwrap_or(now);
        let new = released(&episodes, &show.seen, since, now, &Local);
        notices.extend(notice(&show.name, &new, settings.locale.as_deref()));
        told.insert(show.key.clone(), now);
    }
    // Antes de avisar: mejor perder un aviso que repetirlo cada 3 horas.
    let json = serde_json::to_string(&told).map_err(|error| error.to_string())?;
    library_file::write(&path, &json).map_err(|error| error.to_string())?;
    if notices.is_empty() {
        return Ok(());
    }
    let open = open_label(settings.locale.as_deref());
    show(&notices, open)
        .await
        .map_err(|error| error.to_string())
}

fn read<T: DeserializeOwned>(path: PathBuf) -> Option<T> {
    let json = fs::read_to_string(&path).ok()?;
    serde_json::from_str(&json)
        .map_err(|error| log::warn!("{}: {error}", path.display()))
        .ok()
}

async fn episodes(client: &Client, show: &Followed) -> Option<Vec<Episode>> {
    for url in &show.urls {
        match addon_http::fetch(client, url).await {
            Ok(mut answer) => {
                if let Some(Value::Array(videos)) =
                    answer.pointer_mut("/meta/videos").map(Value::take)
                {
                    // Uno que no se entiende no estropea los demás.
                    return Some(
                        videos
                            .into_iter()
                            .filter_map(|video| serde_json::from_value(video).ok())
                            .collect(),
                    );
                }
            }
            Err(error) => log::warn!("{}: {error}", show.name),
        }
    }
    None
}

/// Los que salieron después de `since` y no se han empezado. Es la misma regla que
/// `releasedSince` en packages/library: la medianoche exacta en UTC es una fecha sin
/// hora, y vale la de aquí.
fn released<'a, Z: TimeZone>(
    episodes: &'a [Episode],
    seen: &HashSet<String>,
    since: DateTime<Utc>,
    now: DateTime<Utc>,
    zone: &Z,
) -> Vec<&'a Episode> {
    let date = |released: DateTime<Utc>| {
        if released.time() != NaiveTime::MIN {
            return released;
        }
        zone.from_local_datetime(&released.naive_utc())
            .earliest()
            .map_or(released, |local| local.with_timezone(&Utc))
    };
    episodes
        .iter()
        .filter(|episode| {
            episode
                .released
                .map(date)
                .is_some_and(|date| date > since && date <= now)
                && !seen.contains(&episode.id)
        })
        .collect()
}

fn notice(name: &str, new: &[&Episode], locale: Option<&str>) -> Option<Notice> {
    let count = new.len();
    let text = match new {
        [] => return None,
        [Episode {
            season: Some(season),
            episode: Some(episode),
            ..
        }] => match locale {
            Some("en") => format!("S{season} E{episode} is out"),
            Some("pt") => format!("Saiu T{season} E{episode}"),
            _ => format!("Salió T{season} E{episode}"),
        },
        [_] => match locale {
            Some("en") => "A new episode is out".into(),
            Some("pt") => "Saiu um episódio novo".into(),
            _ => "Salió un episodio nuevo".into(),
        },
        _ => match locale {
            Some("en") => format!("{count} new episodes are out"),
            Some("pt") => format!("Saíram {count} episódios novos"),
            _ => format!("Salieron {count} episodios nuevos"),
        },
    };
    Some(Notice {
        title: name.to_owned(),
        text,
    })
}

fn open_label(locale: Option<&str>) -> &'static str {
    match locale {
        Some("en") => "Open Orbit",
        _ => "Abrir Orbit",
    }
}

#[zbus::proxy(
    interface = "org.freedesktop.Notifications",
    default_service = "org.freedesktop.Notifications",
    default_path = "/org/freedesktop/Notifications"
)]
trait Notifications {
    #[allow(clippy::too_many_arguments)]
    fn notify(
        &self,
        app_name: &str,
        replaces_id: u32,
        app_icon: &str,
        summary: &str,
        body: &str,
        actions: &[&str],
        hints: HashMap<&str, zbus::Variant<'_>>,
        expire_timeout: i32,
    ) -> zbus::Result<u32>;

    #[zbus(signal)]
    fn action_invoked(&self, id: u32, action_key: &str) -> zbus::Result<()>;

    #[zbus(signal)]
    fn notification_closed(&self, id: u32, reason: u32) -> zbus::Result<()>;
}

/// Muestra los avisos y espera un rato por si se pulsa alguno.
async fn show(notices: &[Notice], open: &str) -> zbus::Result<()> {
    let bus = zbus::Connection::session().await?;
    let notifications = NotificationsProxy::new(&bus).await?;
    let mut clicks = notifications.receive_action_invoked().await?;
    let mut closed = notifications.receive_notification_closed().await?;
    let mut pending = HashSet::new();
    for Notice { title, text } in notices {
        // Los nombres los dan los Add-ons, y algunos escritorios leen etiquetas en el
        // texto: el nombre va en el título, que nunca las lleva.
        let actions = ["default", open];
        let id = notifications
            .notify(
                "Orbit",
                0,
                "orbit",
                title,
                text,
                &actions,
                HashMap::new(),
                -1,
            )
            .await?;
        pending.insert(id);
    }
    let answer = async {
        while !pending.is_empty() {
            tokio::select! {
                Some(click) = clicks.next() => {
                    if click.args().is_ok_and(|args| pending.contains(&args.id)) {
                        return open_orbit(&bus).await;
                    }
                }
                Some(close) = closed.next() => {
                    if let Ok(args) = close.args() {
                        pending.remove(&args.id);
                    }
                }
                else => break,
            }
        }
        Ok(())
    };
    tokio::time::timeout(WAIT_FOR_CLICK, answer)
        .await
        .unwrap_or(Ok(()))
}

/// Trae al frente la ventana, si ya está abierta. Si no, abre Orbit.
async fn open_orbit(bus: &zbus::Connection) -> zbus::Result<()> {
    let raised = bus
        .call_method(
            Some("org.mpris.MediaPlayer2.orbit"),
            "/org/mpris/MediaPlayer2",
            Some("org.mpris.MediaPlayer2"),
            "Raise",
            &(),
        )
        .await;
    if raised.is_err() {
        // Como servicio aparte: systemd cierra todo lo que abre este al terminar.
        let program = std::env::current_exe()?;
        Command::new("systemd-run")
            .args(["--user", "--collect", "--quiet"])
            .arg(program)
            .status()?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use chrono::FixedOffset;

    use super::*;

    fn at(date: &str) -> DateTime<Utc> {
        date.parse().unwrap()
    }

    fn episode(id: &str, released: &str) -> Episode {
        serde_json::from_value(serde_json::json!({
            "id": id, "season": 2, "episode": 5, "released": released, "title": "x",
        }))
        .unwrap()
    }

    #[test]
    fn finds_what_came_out_since_the_last_time() {
        let mexico = FixedOffset::west_opt(6 * 3600).unwrap();
        let episodes = [
            episode("viejo", "2026-12-20T03:00:00.000Z"),
            episode("visto", "2026-12-26T03:00:00.000Z"),
            episode("nuevo", "2026-12-26T03:00:00.000Z"),
            // Sin hora: en México todavía no es 27.
            episode("mañana", "2026-12-27T00:00:00.000Z"),
        ];
        let seen = HashSet::from(["visto".to_owned()]);
        let ids = |now: &str| -> Vec<String> {
            released(
                &episodes,
                &seen,
                at("2026-12-25T00:00:00Z"),
                at(now),
                &mexico,
            )
            .iter()
            .map(|episode| episode.id.clone())
            .collect()
        };
        assert_eq!(ids("2026-12-27T02:00:00Z"), ["nuevo"]);
        assert_eq!(ids("2026-12-27T07:00:00Z"), ["nuevo", "mañana"]);
    }

    #[test]
    fn writes_one_notice_per_show_in_the_language_of_the_app() {
        let one = episode("a", "2026-12-20T03:00:00.000Z");
        let text = |new: &[&Episode], locale| notice("Cosmos", new, locale).map(|it| it.text);
        assert_eq!(text(&[], None), None);
        assert_eq!(text(&[&one], None).unwrap(), "Salió T2 E5");
        assert_eq!(text(&[&one], Some("en")).unwrap(), "S2 E5 is out");
        assert_eq!(
            text(&[&one, &one], Some("pt")).unwrap(),
            "Saíram 2 episódios novos"
        );
        let unnumbered = Episode {
            season: None,
            ..one
        };
        assert_eq!(
            text(&[&unnumbered], Some("es")).unwrap(),
            "Salió un episodio nuevo"
        );
    }

    #[test]
    fn a_missing_setting_counts_as_on() {
        let settings: Settings = serde_json::from_str(r#"{"language":"es"}"#).unwrap();
        assert_eq!(settings.notify_episodes, None);
        let settings: Settings = serde_json::from_str(
            r#"{"notifyEpisodes":false,"episodesSeenAt":"2026-12-27T00:00:00.000Z","locale":"en"}"#,
        )
        .unwrap();
        assert_eq!(settings.notify_episodes, Some(false));
        assert!(settings.episodes_seen_at.is_some());
    }
}
