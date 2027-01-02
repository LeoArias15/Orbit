//! Abre el instalador de Windows, que cierra Orbit, lo sustituye y lo vuelve a abrir.
//! Se instala solo para esta persona, así que no hace falta ser administrador.

use std::ffi::c_void;
use std::path::Path;
use std::process::Command;
use std::{fs, ptr};

use semver::Version;
use tauri::AppHandle;
use windows::core::{w, HSTRING};
use windows::Win32::Storage::FileSystem::{
    GetFileVersionInfoSizeW, GetFileVersionInfoW, VerQueryValueW, VS_FIXEDFILEINFO,
};

pub(super) fn installer_name(version: &Version) -> String {
    format!("Orbit_{version}_x64-setup.exe")
}

/// La carpeta de datos de cada persona ya es solo suya.
pub(super) fn create_private(folder: &Path) -> std::io::Result<()> {
    fs::create_dir(folder)
}

/// La firma vale para cualquier versión: esto evita que una anterior se haga
/// pasar por la nueva.
pub(super) async fn check_package(file: &Path, version: &Version) -> Result<(), String> {
    if file_version(file) == Some((version.major, version.minor, version.patch)) {
        Ok(())
    } else {
        Err("El instalador no corresponde a la versión anunciada, así que no se instaló.".into())
    }
}

fn file_version(file: &Path) -> Option<(u64, u64, u64)> {
    let file = HSTRING::from(file);
    // SAFETY: `data` tiene el tamaño que pide Windows y vive hasta el final.
    // `VerQueryValueW` devuelve un puntero dentro de `data`.
    let info = unsafe {
        let size = GetFileVersionInfoSizeW(&file, None);
        if size == 0 {
            return None;
        }
        let mut data = vec![0_u8; size as usize];
        GetFileVersionInfoW(&file, None, size, data.as_mut_ptr().cast()).ok()?;
        let mut info: *mut c_void = ptr::null_mut();
        let mut length = 0;
        let found = VerQueryValueW(data.as_ptr().cast(), w!("\\"), &mut info, &mut length);
        if !found.as_bool() || (length as usize) < size_of::<VS_FIXEDFILEINFO>() {
            return None;
        }
        info.cast::<VS_FIXEDFILEINFO>().read_unaligned()
    };
    let (high, low) = (info.dwProductVersionMS, info.dwProductVersionLS);
    Some((
        u64::from(high >> 16),
        u64::from(high & 0xFFFF),
        u64::from(low >> 16),
    ))
}

/// No vuelve si sale bien: Orbit se cierra para que el instalador lo sustituya.
pub(super) async fn install(app: &AppHandle, file: &Path) -> Result<(), String> {
    // Solo enseña el avance, y al terminar abre Orbit.
    Command::new(file)
        .args(["/P", "/R", "/UPDATE"])
        .spawn()
        .map_err(|error| {
            log::warn!("instalador: {error}");
            "No se pudo abrir el instalador de la actualización."
        })?;
    app.exit(0);
    std::future::pending().await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_version_of_a_program() {
        let system = std::env::var("SystemRoot").unwrap();
        let (major, ..) = file_version(&Path::new(&system).join("explorer.exe")).unwrap();
        assert!(major >= 10);
        assert_eq!(file_version(Path::new("no-existe.exe")), None);
    }
}
