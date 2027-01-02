//! Averigua qué puede mostrar y decodificar esta computadora, para elegir la
//! fuente que más le conviene.

#[cfg_attr(target_os = "linux", path = "device/linux.rs")]
#[cfg_attr(windows, path = "device/windows.rs")]
mod system;

use std::sync::OnceLock;
use std::thread;

use serde::Serialize;
use tauri::WebviewWindow;

#[derive(Serialize)]
struct Screen {
    width: u32,
    height: u32,
}

/// Mismos nombres que `Decoder` en packages/addons/src/choose.ts.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
struct Decoder {
    codec: &'static str,
    ten_bit: bool,
    max_height: u32,
}

#[derive(Serialize)]
pub struct Device {
    screen: Screen,
    threads: usize,
    decoders: Vec<Decoder>,
}

#[tauri::command(async)]
pub fn device_info(window: WebviewWindow) -> Result<Device, String> {
    let monitor = window
        .current_monitor()
        .and_then(|current| Ok(current.or(window.primary_monitor()?)))
        .map_err(|error| error.to_string())?
        .ok_or("No se encontró la pantalla.")?;
    let size = monitor.size();
    // La tarjeta no cambia mientras Orbit está abierto.
    static DECODERS: OnceLock<Vec<Decoder>> = OnceLock::new();
    Ok(Device {
        screen: Screen {
            width: size.width,
            height: size.height,
        },
        threads: thread::available_parallelism().map_or(1, |threads| threads.get()),
        decoders: DECODERS.get_or_init(system::card_decoders).clone(),
    })
}
