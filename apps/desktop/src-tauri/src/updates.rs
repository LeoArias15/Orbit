//! Busca versiones nuevas de Orbit, comprueba su firma y las instala.
//!
//! El instalador se ejecuta como administrador, así que nada se instala sin la
//! firma de `actualizaciones.pub` ni sin que la persona lo pida.

use std::fs::{self, DirBuilder};
use std::os::unix::fs::DirBuilderExt;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::{Mutex as StdMutex, PoisonError};
use std::time::Duration;

use base64::{engine::general_purpose::STANDARD, Engine};
use minisign_verify::{PublicKey, Signature};
use reqwest::Client;
use semver::Version;
use serde::{Deserialize, Serialize};
use tauri::{ipc::Channel, AppHandle, Manager, State};
use tokio::process::Command;
use tokio::sync::Mutex;

const LATEST: &str = "https://api.github.com/repos/LeoArias15/Orbit/releases/latest";
const KEY: &str = include_str!("../actualizaciones.pub");
const DOWNLOAD_TIMEOUT: Duration = Duration::from_secs(30 * 60);
/// El instalador ocupa unos 10 MB.
const MAX_BYTES: u64 = 300 * 1024 * 1024;
const MAX_SIGNATURE_BYTES: u64 = 64 * 1024;

#[derive(Default)]
pub struct Updates {
    found: StdMutex<Option<Release>>,
    installing: Mutex<()>,
}

/// Lo que responde GitHub.
#[derive(Debug, Clone, Deserialize)]
struct Release {
    tag_name: String,
    #[serde(default)]
    body: Option<String>,
    assets: Vec<Asset>,
}

#[derive(Debug, Clone, Deserialize)]
struct Asset {
    name: String,
    size: u64,
    browser_download_url: String,
}

/// Mismos nombres que `Update` en src/lib/backend.ts.
#[derive(Debug, PartialEq, Serialize)]
pub struct Update {
    version: String,
    notes: String,
    bytes: u64,
}

#[derive(Clone, Serialize)]
#[serde(tag = "step", rename_all = "camelCase")]
pub enum Progress {
    Downloading { percent: u64 },
    Installing,
}

impl Release {
    fn version(&self) -> Option<Version> {
        Version::parse(self.tag_name.strip_prefix('v')?).ok()
    }

    fn asset(&self, suffix: &str) -> Option<&Asset> {
        let name = format!("Orbit_{}_amd64.deb{suffix}", self.version()?);
        self.assets.iter().find(|asset| asset.name == name)
    }

    fn installer(&self) -> Option<&Asset> {
        self.asset("")
    }

    fn signature(&self) -> Option<&Asset> {
        self.asset(".sig")
    }

    /// Una versión sin firma no se ofrece: Orbit no podría instalarla.
    fn update_from(&self, current: &Version) -> Result<Option<Update>, String> {
        let version = self
            .version()
            .ok_or("No se entiende la última versión publicada.")?;
        if version <= *current {
            return Ok(None);
        }
        let (Some(installer), Some(_)) = (self.installer(), self.signature()) else {
            return Err(format!(
                "Orbit {version} está publicada, pero le falta el instalador firmado."
            ));
        };
        Ok(Some(Update {
            version: version.to_string(),
            notes: self.body.clone().unwrap_or_default(),
            bytes: installer.size,
        }))
    }
}

/// Las pruebas en desarrollo usan un servidor y una firma propios.
fn setting(name: &str, value: &str) -> String {
    if cfg!(debug_assertions) {
        if let Ok(own) = std::env::var(name) {
            return own;
        }
    }
    value.into()
}

fn folder(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_cache_dir()
        .map(|cache| cache.join("updates"))
        .map_err(|error| error.to_string())
}

/// Borra lo que quedó de la actualización anterior.
pub fn clean(app: &AppHandle) {
    if let Ok(folder) = folder(app) {
        let _ = fs::remove_dir_all(folder);
    }
}

#[tauri::command]
pub async fn update_check(
    app: AppHandle,
    client: State<'_, Client>,
    updates: State<'_, Updates>,
) -> Result<Option<Update>, String> {
    let response = client
        .get(setting("ORBIT_UPDATE_URL", LATEST))
        .header("Accept", "application/vnd.github+json")
        .send()
        .await
        .map_err(|error| {
            log::warn!("actualizaciones: {error:?}");
            "No se pudo conectar con GitHub."
        })?;
    if !response.status().is_success() {
        let status = response.status().as_u16();
        return Err(format!("GitHub respondió con un error ({status})."));
    }
    let release: Release = response
        .json()
        .await
        .map_err(|_| "La respuesta de GitHub no se entiende.")?;
    let update = release.update_from(&app.package_info().version)?;
    *updates.found.lock().unwrap_or_else(PoisonError::into_inner) =
        update.is_some().then_some(release);
    Ok(update)
}

#[tauri::command]
pub async fn update_install(
    app: AppHandle,
    client: State<'_, Client>,
    updates: State<'_, Updates>,
    on_progress: Channel<Progress>,
) -> Result<(), String> {
    let _guard = updates
        .installing
        .try_lock()
        .map_err(|_| "Ya se está instalando.")?;
    let release = updates
        .found
        .lock()
        .unwrap_or_else(PoisonError::into_inner)
        .clone();
    let (version, installer, signature) = release
        .as_ref()
        .and_then(|release| {
            Some((
                release.version()?,
                release.installer()?,
                release.signature()?,
            ))
        })
        .ok_or("No hay ninguna actualización pendiente.")?;

    let folder = folder(&app)?;
    let file = folder.join(&installer.name);
    let key = setting("ORBIT_UPDATE_KEY", KEY);
    let signature = download(&client, signature, MAX_SIGNATURE_BYTES, |_| ()).await?;
    // Si antes se canceló la contraseña, ya está descargado.
    let downloaded = fs::read(&file).is_ok_and(|bytes| verify(&key, &bytes, &signature).is_ok());
    if !downloaded {
        let _ = on_progress.send(Progress::Downloading { percent: 0 });
        let bytes = download(&client, installer, MAX_BYTES, |percent| {
            let _ = on_progress.send(Progress::Downloading { percent });
        })
        .await?;
        verify(&key, &bytes, &signature)?;
        save(&folder, &file, &bytes).map_err(|error| {
            log::warn!("actualizaciones: {error}");
            "No se pudo guardar la actualización en el disco."
        })?;
    }
    check_package(&file, &version).await?;
    let _ = on_progress.send(Progress::Installing);
    install(&file).await?;
    clean(&app);
    Ok(())
}

#[tauri::command]
pub fn update_restart(app: AppHandle) {
    app.restart();
}

async fn download(
    client: &Client,
    asset: &Asset,
    max_bytes: u64,
    on_percent: impl Fn(u64),
) -> Result<Vec<u8>, String> {
    let cut = |error: reqwest::Error| {
        log::warn!("actualizaciones: {error:?}");
        "Se cortó la descarga de la actualización. Inténtalo de nuevo."
    };
    let mut response = client
        .get(&asset.browser_download_url)
        .timeout(DOWNLOAD_TIMEOUT)
        .send()
        .await
        .and_then(|response| response.error_for_status())
        .map_err(cut)?;
    let mut bytes = Vec::new();
    let mut last = 0;
    while let Some(chunk) = response.chunk().await.map_err(cut)? {
        bytes.extend_from_slice(&chunk);
        let done = bytes.len() as u64;
        if done > max_bytes {
            return Err("La actualización es demasiado grande.".into());
        }
        let percent = (done * 100 / asset.size.max(1)).min(100);
        if percent > last {
            last = percent;
            on_percent(percent);
        }
    }
    Ok(bytes)
}

/// `tauri signer` guarda la llave y la firma de minisign en base64.
fn verify(key: &str, bytes: &[u8], signature: &[u8]) -> Result<(), String> {
    let plain = |encoded: &[u8]| {
        STANDARD
            .decode(encoded.trim_ascii())
            .ok()
            .and_then(|text| String::from_utf8(text).ok())
    };
    let key = plain(key.as_bytes()).and_then(|text| PublicKey::decode(&text).ok());
    let signature = plain(signature).and_then(|text| Signature::decode(&text).ok());
    match (key, signature) {
        (Some(key), Some(signature)) if key.verify(bytes, &signature, false).is_ok() => Ok(()),
        _ => Err("La actualización no trae la firma de Orbit, así que no se instaló.".into()),
    }
}

/// La carpeta es solo de esta persona, para que nadie más cambie el archivo
/// entre la comprobación y la instalación.
fn save(folder: &Path, file: &Path, bytes: &[u8]) -> std::io::Result<()> {
    let _ = fs::remove_dir_all(folder);
    if let Some(parent) = folder.parent() {
        fs::create_dir_all(parent)?;
    }
    DirBuilder::new().mode(0o700).create(folder)?;
    fs::write(file, bytes)
}

/// La firma vale para cualquier versión: esto evita que una anterior se haga
/// pasar por la nueva.
async fn check_package(file: &Path, version: &Version) -> Result<(), String> {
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
async fn install(file: &Path) -> Result<(), String> {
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

#[cfg(test)]
mod tests {
    use super::*;

    // Hechas con `tauri signer`; la llave privada se descartó.
    const TEST_KEY: &str = "dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IDQwREQzNTQ1RTA1NkRDMUQKUldRZDNGYmdSVFhkUU1KUTJjeGdmby9DQUpJdytWUjhLZ3FIRGlTOXhrZXhKRGZFSTF1U2Z6SVcK";
    const TEST_SIGNATURE: &str = "dW50cnVzdGVkIGNvbW1lbnQ6IHNpZ25hdHVyZSBmcm9tIHRhdXJpIHNlY3JldCBrZXkKUlVRZDNGYmdSVFhkUUVGTUc5UmpRRUZ1ZFRaWFZVb2tSVk9La29DbmVRN1FNbGViSi9nTGtuc09SNnNLRkt0SFdKWnZUVi9nR2VnRlN2UUVwc1FxUitTbnJkQmp0eGdMYkFVPQp0cnVzdGVkIGNvbW1lbnQ6IHRpbWVzdGFtcDoxNzk4MzMyMjUzCWZpbGU6ZgpGeXdGS1dFeUtVeTlYRnZwTndnQVdsRGUzenVZbWRGOVJ3R0Z6c1VmeXNuaFoxd1NNM25tZEVNcDJETVd5S0E4VDE5dVVSNGF3WDdSVis4dUp6NytDUT09Cg==";

    fn release(tag: &str, files: &[&str]) -> Release {
        Release {
            tag_name: tag.into(),
            body: Some("Novedades".into()),
            assets: files
                .iter()
                .map(|name| Asset {
                    name: (*name).into(),
                    size: 10,
                    browser_download_url: String::new(),
                })
                .collect(),
        }
    }

    #[test]
    fn offers_only_newer_signed_versions() {
        let current = Version::new(0, 9, 0);
        let signed = ["Orbit_0.10.0_amd64.deb", "Orbit_0.10.0_amd64.deb.sig"];
        let update = release("v0.10.0", &signed).update_from(&current).unwrap();
        assert_eq!(update.unwrap().version, "0.10.0");
        assert!(release("v0.10.0", &signed[..1])
            .update_from(&current)
            .is_err());
        assert!(release("v0.11.0", &signed).update_from(&current).is_err());
        assert!(release("nada", &signed).update_from(&current).is_err());
        for tag in ["v0.9.0", "v0.8.1"] {
            assert_eq!(release(tag, &[]).update_from(&current), Ok(None), "{tag}");
        }
    }

    #[test]
    fn rejects_a_changed_file_and_another_key() {
        let signature = TEST_SIGNATURE.as_bytes();
        assert_eq!(verify(TEST_KEY, b"orbit", signature), Ok(()));
        assert!(verify(TEST_KEY, b"orbiT", signature).is_err());
        assert!(verify(KEY, b"orbit", signature).is_err());
        assert!(verify(TEST_KEY, b"orbit", b"").is_err());
    }

    #[test]
    fn orbit_carries_a_valid_key() {
        let text = STANDARD.decode(KEY.trim()).unwrap();
        assert!(PublicKey::decode(std::str::from_utf8(&text).unwrap()).is_ok());
    }
}
