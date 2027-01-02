//! Enciende y apaga el módulo P2P, y le pasa los torrents que traen
//! los Add-ons. Qué archivo del torrent se reproduce lo decide
//! `crates/orbit-p2p`, no la interfaz.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, PoisonError};

use orbit_p2p::{Catalogue, Limits, Open, Playback, Status, Work};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::sync::watch;

use crate::library_file;

/// Vale también después de actualizar Orbit con la aplicación abierta.
#[cfg(target_os = "linux")]
fn this_program() -> std::io::Result<PathBuf> {
    Ok("/proc/self/exe".into())
}

/// Windows no deja actualizar Orbit con la aplicación abierta.
#[cfg(windows)]
fn this_program() -> std::io::Result<PathBuf> {
    std::env::current_exe()
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    enabled: bool,
    upload_kilobytes: u32,
    disk_megabytes: u32,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            enabled: false,
            upload_kilobytes: 200,
            disk_megabytes: 2_000,
        }
    }
}

impl Settings {
    /// Si el archivo falta o no se entiende, P2P queda apagado.
    fn read(path: &Path) -> Self {
        fs::read_to_string(path)
            .ok()
            .and_then(|json| serde_json::from_str(&json).ok())
            .unwrap_or_default()
    }

    fn limits(self) -> Limits {
        Limits {
            upload_bytes_per_second: self.upload_kilobytes.saturating_mul(1_000),
            disk_bytes: u64::from(self.disk_megabytes) * 1_000_000,
        }
    }
}

pub struct P2p {
    settings: Mutex<Settings>,
    settings_file: PathBuf,
    /// Lo que se descarga de la película en curso.
    folder: PathBuf,
    playback: Mutex<Option<Playback>>,
    /// Cambia al abrir o cerrar: lo que se estuviera abriendo se abandona.
    turn: watch::Sender<u64>,
}

impl P2p {
    pub fn new(app: &AppHandle) -> tauri::Result<Self> {
        let settings_file = app.path().app_data_dir()?.join("p2p.json");
        let folder = app.path().app_cache_dir()?.join("p2p");
        orbit_p2p::clean(&folder);
        Ok(Self {
            settings: Mutex::new(Settings::read(&settings_file)),
            settings_file,
            folder,
            playback: Mutex::default(),
            turn: watch::Sender::new(0),
        })
    }

    fn settings(&self) -> Settings {
        *lock(&self.settings)
    }

    async fn close(&self) -> u64 {
        let mut turn = 0;
        self.turn.send_modify(|current| {
            *current += 1;
            turn = *current;
        });
        let playback = lock(&self.playback).take();
        if let Some(playback) = playback {
            playback.stop().await;
        }
        turn
    }

    async fn open(
        &self,
        open: &Open,
        on_status: impl Fn(Status) + Send + 'static,
    ) -> Result<String, String> {
        let settings = self.settings();
        if !settings.enabled {
            return Err("P2P está apagado. Puedes activarlo en Add-ons.".into());
        }
        let program = this_program().map_err(|error| error.to_string())?;
        let turn = self.close().await;
        let mut turns = self.turn.subscribe();
        let folder = self.folder.join(turn.to_string());
        let playback = tokio::select! {
            started = Playback::start(
                &program,
                open,
                &folder,
                settings.limits(),
on_status,
            ) => started?,
            _ = turns.wait_for(|current| *current != turn) => {
                orbit_p2p::clean(&folder);
                return Err("Se dejó de abrir la película.".into());
            }
        };
        let url = playback.url.clone();
        // Pudo cerrarse justo al terminar de abrir.
        let late = {
            let mut current = lock(&self.playback);
            if *self.turn.borrow() == turn {
                current.replace(playback)
            } else {
                Some(playback)
            }
        };
        match late {
            None => Ok(url),
            Some(playback) => {
                playback.stop().await;
                Err("Se dejó de abrir la película.".into())
            }
        }
    }
}

fn lock<T>(value: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    value.lock().unwrap_or_else(PoisonError::into_inner)
}

#[derive(Serialize)]
pub struct Overview {
    settings: Settings,
    /// Las obras con autor y licencia comprobados, para señalarlas.
    /// Ya no son las únicas que se pueden reproducir.
    works: Vec<Work>,
}

#[tauri::command]
pub fn p2p_overview(p2p: State<'_, P2p>) -> Overview {
    Overview {
        settings: p2p.settings(),
        works: Catalogue::load().works().cloned().collect(),
    }
}

/// Los límites nuevos valen desde la siguiente película. Apagarlo corta la actual.
#[tauri::command]
pub async fn p2p_configure(p2p: State<'_, P2p>, settings: Settings) -> Result<(), String> {
    let json = serde_json::to_string(&settings).map_err(|error| error.to_string())?;
    library_file::write(&p2p.settings_file, &json).map_err(|error| error.to_string())?;
    *lock(&p2p.settings) = settings;
    if !settings.enabled {
        p2p.close().await;
    }
    Ok(())
}

/// Devuelve la dirección local del video, o por qué no se puede ver.
/// `file_idx` y `filename` son lo que el Add-on sabe del archivo;
/// `trackers`, dónde encontrar a quien lo comparte.
#[tauri::command]
pub async fn p2p_open(
    app: AppHandle,
    p2p: State<'_, P2p>,
    info_hash: String,
    file_idx: Option<usize>,
    filename: Option<String>,
    trackers: Vec<String>,
) -> Result<String, String> {
    let open = Open {
        info_hash,
        file_index: file_idx,
        filename,
        trackers,
    };
    p2p.open(&open, move |status| {
        let _ = app.emit("p2p-status", &status);
    })
    .await
}

#[tauri::command]
pub async fn p2p_close(p2p: State<'_, P2p>) -> Result<(), String> {
    p2p.close().await;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn module(folder: &Path, settings: Settings) -> P2p {
        P2p {
            settings: Mutex::new(settings),
            settings_file: folder.join("p2p.json"),
            folder: folder.join("p2p"),
            playback: Mutex::default(),
            turn: watch::Sender::new(0),
        }
    }

    #[test]
    fn stays_off_until_someone_turns_it_on() {
        let folder = std::env::temp_dir().join(format!("orbit-p2p-{}", std::process::id()));
        let file = folder.join("p2p.json");
        assert!(!Settings::read(&file).enabled);
        for broken in ["", "{\"enabled\": 1}"] {
            library_file::write(&file, broken).unwrap();
            assert!(!Settings::read(&file).enabled, "{broken}");
        }
        library_file::write(&file, "{\"enabled\": true}").unwrap();
        assert!(Settings::read(&file).enabled);
        fs::remove_dir_all(&folder).unwrap();

        let off = module(&folder, Settings::default());
        let answer = tauri::async_runtime::block_on(
            off.open(&Open::new("08ada5a7a6183aae1e09d831df6748d566095a10"), |_| {}),
        );
        assert!(answer.unwrap_err().contains("apagado"));
        assert!(!folder.exists());
    }
}
