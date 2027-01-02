//! Avisos de Windows: una tarea programada y las notificaciones del sistema.

use std::fs;
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::Duration;

use tokio::sync::mpsc::unbounded_channel;
use windows::core::{Result, HSTRING};
use windows::Data::Xml::Dom::XmlDocument;
use windows::Foundation::TypedEventHandler;
use windows::Win32::System::Threading::CREATE_NO_WINDOW;
use windows::UI::Notifications::{
    ToastDismissalReason, ToastDismissedEventArgs, ToastFailedEventArgs, ToastNotification,
    ToastNotificationManager,
};

use super::{Notice, ARG};
use crate::{instance, APP_ID};

/// El desinstalador la borra por este nombre: ver windows/instalador.nsh.
const TASK: &str = "Orbit avisos";
/// El aviso solo responde al clic mientras el proceso sigue vivo. La tarea vuelve a
/// las 3 horas, y no debe encontrarlo abierto.
const WAIT_FOR_CLICK: Duration = Duration::from_secs(2 * 60 * 60);

pub(super) fn data_folder() -> Option<PathBuf> {
    std::env::var_os("APPDATA").map(PathBuf::from)
}

/// Deja programado `orbit --avisos` cada 3 horas. En desarrollo no.
pub fn enable_timer() {
    if cfg!(debug_assertions) {
        return;
    }
    std::thread::spawn(|| {
        if let Err(error) = create_task() {
            log::warn!("sin avisos con Orbit cerrado: {error}");
        }
    });
}

fn create_task() -> std::io::Result<()> {
    let program = std::env::current_exe()?;
    let file = std::env::temp_dir().join(format!("orbit-avisos-{}.xml", std::process::id()));
    // El programador de tareas pide UTF-16.
    let text: Vec<u8> = std::iter::once(0xFEFF)
        .chain(task(&program).encode_utf16())
        .flat_map(u16::to_le_bytes)
        .collect();
    fs::write(&file, text)?;
    let output = Command::new("schtasks")
        .args(["/Create", "/F", "/TN", TASK, "/XML"])
        .arg(&file)
        .creation_flags(CREATE_NO_WINDOW.0)
        .output();
    let _ = fs::remove_file(&file);
    let output = output?;
    if output.status.success() {
        return Ok(());
    }
    Err(std::io::Error::other(
        String::from_utf8_lossy(&output.stderr).into_owned(),
    ))
}

/// Con un XML y no con las opciones de `schtasks`, que no dejan avisar con batería.
fn task(program: &Path) -> String {
    let program = escape(&program.display().to_string());
    format!(
        r#"<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <Triggers>
    <TimeTrigger>
      <Repetition><Interval>PT3H</Interval></Repetition>
      <StartBoundary>2026-01-01T00:10:00</StartBoundary>
    </TimeTrigger>
  </Triggers>
  <Settings>
    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <StartWhenAvailable>true</StartWhenAvailable>
    <RunOnlyIfNetworkAvailable>true</RunOnlyIfNetworkAvailable>
    <ExecutionTimeLimit>PT3H</ExecutionTimeLimit>
  </Settings>
  <Actions>
    <Exec><Command>"{program}"</Command><Arguments>{ARG}</Arguments></Exec>
  </Actions>
</Task>
"#
    )
}

/// Muestra los avisos y espera un rato por si se pulsa alguno.
pub(super) async fn show(notices: &[Notice], open: &str) -> Result<()> {
    let notifier = ToastNotificationManager::CreateToastNotifierWithId(&HSTRING::from(APP_ID))?;
    // `true` si se pulsó; `false` si se cerró.
    let (sender, mut answers) = unbounded_channel();
    let mut toasts = Vec::new();
    for notice in notices {
        let document = XmlDocument::new()?;
        document.LoadXml(&HSTRING::from(toast(notice, open)))?;
        let toast = ToastNotification::CreateToastNotification(&document)?;
        let clicked = sender.clone();
        toast.Activated(&TypedEventHandler::new(move |_, _| {
            let _ = clicked.send(true);
            Ok(())
        }))?;
        let closed = sender.clone();
        toast.Dismissed(&TypedEventHandler::new(
            move |_, event: windows::core::Ref<ToastDismissedEventArgs>| {
                // Si solo se acabó su tiempo, sigue en el centro de notificaciones y
                // todavía se puede pulsar.
                let reason = event.ok()?.Reason()?;
                log::info!("aviso cerrado: {reason:?}");
                if reason != ToastDismissalReason::TimedOut {
                    let _ = closed.send(false);
                }
                Ok(())
            },
        ))?;
        let failed = sender.clone();
        toast.Failed(&TypedEventHandler::new(
            move |_, event: windows::core::Ref<ToastFailedEventArgs>| {
                log::warn!("Windows no mostró el aviso: {:?}", event.ok()?.ErrorCode()?);
                let _ = failed.send(false);
                Ok(())
            },
        ))?;
        notifier.Show(&toast)?;
        toasts.push(toast);
    }
    let answer = async {
        for _ in 0..toasts.len() {
            if answers.recv().await == Some(true) {
                return true;
            }
        }
        false
    };
    if tokio::time::timeout(WAIT_FOR_CLICK, answer).await == Ok(true) && !instance::raise() {
        let opened = std::env::current_exe().and_then(|program| Command::new(program).spawn());
        if let Err(error) = opened {
            log::error!("no se pudo abrir Orbit: {error}");
        }
    }
    Ok(())
}

fn toast(Notice { title, text }: &Notice, open: &str) -> String {
    let (title, text, open) = (escape(title), escape(text), escape(open));
    format!(
        r#"<toast><visual><binding template="ToastGeneric"><text>{title}</text><text>{text}</text></binding></visual><actions><action content="{open}" arguments="abrir"/></actions></toast>"#
    )
}

/// Los nombres los dan los Add-ons: que no puedan añadir nada al aviso.
fn escape(text: &str) -> String {
    text.chars()
        .filter(|letter| !letter.is_control())
        .map(|letter| match letter {
            '&' => "&amp;".into(),
            '<' => "&lt;".into(),
            '>' => "&gt;".into(),
            '"' => "&quot;".into(),
            letter => String::from(letter),
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_cannot_add_anything_to_the_notice() {
        let notice = Notice {
            title: "Tom & <b>\"Jerry\"</b>\u{1}".into(),
            text: "Salió T1 E1".into(),
        };
        let document = XmlDocument::new().unwrap();
        document
            .LoadXml(&HSTRING::from(toast(&notice, "Abrir Orbit")))
            .unwrap();
        assert_eq!(
            document.InnerText().unwrap().to_string(),
            "Tom & <b>\"Jerry\"</b>Salió T1 E1"
        );
    }

    #[test]
    fn writes_a_task_the_system_understands() {
        let xml = task(Path::new(r"C:\Users\José & Ana\Orbit\orbit.exe"));
        let document = XmlDocument::new().unwrap();
        // El texto ya está en memoria: sobra decir en qué codificación.
        let body = xml.split_once('\n').unwrap().1;
        document.LoadXml(&HSTRING::from(body)).unwrap();
        assert!(document
            .InnerText()
            .unwrap()
            .to_string()
            .contains(r#""C:\Users\José & Ana\Orbit\orbit.exe"--avisos"#));
    }
}
