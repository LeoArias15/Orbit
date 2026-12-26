//! Guarda la biblioteca en el disco. Qué contiene es cosa de `packages/library`.

use std::fs::{self, File};
use std::io::{ErrorKind, Write};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, PoisonError};

use tauri::{AppHandle, Manager, State};

/// Evita que dos escrituras usen a la vez el archivo provisional.
#[derive(Default)]
pub struct WriteLock(Mutex<()>);

fn library_path(app: &AppHandle) -> Result<PathBuf, String> {
    let folder = app
        .path()
        .app_data_dir()
        .map_err(|error| error.to_string())?;
    Ok(folder.join("library.json"))
}

#[tauri::command(async)]
pub fn read_library(app: AppHandle) -> Result<Option<String>, String> {
    read(&library_path(&app)?)
}

#[tauri::command(async)]
pub fn write_library(
    app: AppHandle,
    lock: State<'_, WriteLock>,
    json: String,
) -> Result<(), String> {
    let _guard = lock.0.lock().unwrap_or_else(PoisonError::into_inner);
    write(&library_path(&app)?, &json).map_err(|error| error.to_string())
}

fn read(path: &Path) -> Result<Option<String>, String> {
    match fs::read_to_string(path) {
        Ok(json) => Ok(Some(json)),
        Err(error) if error.kind() == ErrorKind::NotFound => Ok(None),
        Err(error) => Err(error.to_string()),
    }
}

/// Escribe aparte y luego sustituye, para que un corte de luz a la mitad no
/// deje la biblioteca incompleta.
pub(crate) fn write(path: &Path, json: &str) -> std::io::Result<()> {
    if let Some(folder) = path.parent() {
        fs::create_dir_all(folder)?;
    }
    let provisional = path.with_extension("json.tmp");
    let mut file = File::create(&provisional)?;
    file.write_all(json.as_bytes())?;
    file.sync_all()?;
    fs::rename(provisional, path)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_the_last_version_written() {
        let folder = std::env::temp_dir().join(format!("orbit-{}", std::process::id()));
        let path = folder.join("library.json");
        assert_eq!(read(&path), Ok(None));
        write(&path, "uno").unwrap();
        write(&path, "dos").unwrap();
        assert_eq!(read(&path), Ok(Some("dos".into())));
        assert_eq!(fs::read_dir(&folder).unwrap().count(), 1);
        fs::remove_dir_all(folder).unwrap();
    }
}
