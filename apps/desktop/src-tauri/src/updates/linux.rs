//! Instala el `.deb` como administrador, con la contraseña de la persona.

use std::fs::DirBuilder;
use std::os::unix::fs::DirBuilderExt;
use std::path::Path;
use std::process::Stdio;

use semver::Version;
use tauri::AppHandle;
use tokio::process::Command;

pub(super) fn installer_name(version: &Version) -> String {
    format!("Orbit_{version}_amd64.deb")
}

/// La carpeta es solo de esta persona, para que nadie más cambie el archivo
/// entre la comprobación y la instalación.
pub(super) fn create_private(folder: &Path) -> std::io::Result<()> {
    DirBuilder::new().mode(0o700).create(folder)
}

/// La firma vale para cualquier versión: esto evita que una anterior se haga
/// pasar por la nueva.
pub(super) async fn check_package(file: &Path, version: &Version) -> Result<(), String> {
    let output = Command::new("dpkg-deb")
        .args(["--show", "--showformat=${Package} ${Version}"])
        .arg(file)
        .output()
        .await
        .map_err(|error| error.to_string())?;
    if output.stdout == format!("orbit {version}").as_bytes() {
        Ok(())
    } else {
        Err("El instalador no corresponde a la versión anunciada, así que no se instaló.".into())
    }
}

/// `pkexec` abre la ventana de contraseña del sistema: Orbit no la ve.
pub(super) async fn install(_app: &AppHandle, file: &Path) -> Result<(), String> {
    let output = Command::new("pkexec")
        .args(["apt-get", "install", "--yes", "--no-remove"])
        .args(["-o", "DPkg::Lock::Timeout=120"])
        .arg(file)
        .stdin(Stdio::null())
        .output()
        .await
        .map_err(|error| {
            log::warn!("pkexec: {error}");
            "No se encontró la ventana de contraseña del sistema."
        })?;
    if output.status.success() {
        return Ok(());
    }
    log::warn!("apt-get: {}", String::from_utf8_lossy(&output.stderr));
    Err(match output.status.code() {
        Some(126) => "No se instaló porque no se confirmó la contraseña.",
        Some(127) => "El sistema no pudo pedir tu contraseña.",
        _ => "El sistema no pudo instalar la actualización. Inténtalo de nuevo en unos minutos.",
    }
    .into())
}
