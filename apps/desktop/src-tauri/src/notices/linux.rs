//! Avisos de Ubuntu: un temporizador de systemd y las notificaciones del escritorio.

use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::Duration;

use gtk::glib;
use zbus::export::ordered_stream::OrderedStreamExt;

use super::Notice;

const TIMER: &str = "orbit-avisos.timer";
/// El aviso solo responde al clic mientras el proceso sigue vivo. El temporizador
/// vuelve a las 3 horas, y no debe encontrarlo abierto.
const WAIT_FOR_CLICK: Duration = Duration::from_secs(2 * 60 * 60);

pub(super) fn data_folder() -> Option<PathBuf> {
    Some(glib::user_data_dir())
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
pub(super) async fn show(notices: &[Notice], open: &str) -> zbus::Result<()> {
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
