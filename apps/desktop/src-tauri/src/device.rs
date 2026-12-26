//! Averigua qué puede mostrar y decodificar esta computadora, para elegir la
//! fuente que más le conviene.

use std::ffi::{c_int, c_uint, c_void};
use std::fs::{self, File};
use std::os::fd::AsRawFd;
use std::path::PathBuf;
use std::sync::OnceLock;
use std::thread;

use libloading::Library;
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
        decoders: DECODERS.get_or_init(card_decoders).clone(),
    })
}

/// Pregunta a cada tarjeta por VA-API, que es lo que usa mpv en Intel y AMD.
/// Si no responde ninguna, Orbit cuenta solo con el procesador.
fn card_decoders() -> Vec<Decoder> {
    let mut cards: Vec<PathBuf> = fs::read_dir("/dev/dri")
        .into_iter()
        .flatten()
        .flatten()
        .map(|entry| entry.path())
        .filter(|path| {
            path.file_name()
                .is_some_and(|name| name.to_string_lossy().starts_with("renderD"))
        })
        .collect();
    cards.sort();
    for card in cards {
        match va::decoders(&card) {
            Ok(found) if !found.is_empty() => {
                log::info!("{} decodifica {found:?}", card.display());
                return found;
            }
            Ok(_) => log::info!("{} no decodifica video", card.display()),
            Err(error) => log::info!("{}: {error}", card.display()),
        }
    }
    Vec::new()
}

/// Lo mínimo de libva, que ya está instalada porque libmpv la necesita.
mod va {
    use super::*;

    type Display = *mut c_void;
    type Initialize = unsafe extern "C" fn(Display, *mut c_int, *mut c_int) -> c_int;
    type Terminate = unsafe extern "C" fn(Display) -> c_int;
    type GetConfigAttributes =
        unsafe extern "C" fn(Display, c_int, c_int, *mut Attribute, c_int) -> c_int;

    /// `VAConfigAttrib`.
    #[repr(C)]
    struct Attribute {
        kind: c_int,
        value: c_uint,
    }

    // Valores de va.h.
    const SUCCESS: c_int = 0;
    const ENTRYPOINT_DECODE: c_int = 1;
    const MAX_PICTURE_HEIGHT: c_int = 19;
    const NOT_SUPPORTED: c_uint = 0x8000_0000;
    const PROFILES: [(c_int, &str, bool); 6] = [
        (7, "h264", false),
        (17, "hevc", false),
        (18, "hevc", true),
        (19, "vp9", false),
        (21, "vp9", true),
        // El perfil principal de AV1 incluye los 10 bits.
        (32, "av1", true),
    ];
    /// Lo que se supone si la tarjeta decodifica pero no dice hasta cuánto.
    const USUAL_MAX_HEIGHT: u32 = 2160;

    pub fn decoders(card: &std::path::Path) -> Result<Vec<Decoder>, Box<dyn std::error::Error>> {
        let file = File::options().read(true).write(true).open(card)?;
        // SAFETY: las firmas son las de va.h y va_drm.h. `file` y las
        // bibliotecas siguen abiertas hasta después de `vaTerminate`.
        unsafe {
            let va = Library::new("libva.so.2")?;
            let va_drm = Library::new("libva-drm.so.2")?;
            let get_display =
                va_drm.get::<unsafe extern "C" fn(c_int) -> Display>(b"vaGetDisplayDRM\0")?;
            let initialize = va.get::<Initialize>(b"vaInitialize\0")?;
            let terminate = va.get::<Terminate>(b"vaTerminate\0")?;
            let get_attributes = va.get::<GetConfigAttributes>(b"vaGetConfigAttributes\0")?;

            let display = get_display(file.as_raw_fd());
            if display.is_null() {
                return Err("libva no reconoce la tarjeta".into());
            }
            let (mut major, mut minor) = (0, 0);
            let started = initialize(display, &mut major, &mut minor);
            let found = PROFILES
                .iter()
                .filter(|_| started == SUCCESS)
                .filter_map(|&(profile, codec, ten_bit)| {
                    let mut height = Attribute {
                        kind: MAX_PICTURE_HEIGHT,
                        value: NOT_SUPPORTED,
                    };
                    // Falla si la tarjeta no decodifica este perfil.
                    let answer =
                        get_attributes(display, profile, ENTRYPOINT_DECODE, &mut height, 1);
                    (answer == SUCCESS).then_some(Decoder {
                        codec,
                        ten_bit,
                        max_height: match height.value {
                            0 | NOT_SUPPORTED => USUAL_MAX_HEIGHT,
                            value => value,
                        },
                    })
                })
                .collect();
            terminate(display);
            if started != SUCCESS {
                return Err(format!("vaInitialize respondió {started}").into());
            }
            Ok(found)
        }
    }
}
