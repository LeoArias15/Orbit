//! Coloca el video dentro de la ventana, debajo de la interfaz.
//!
//! La ventana de Orbit tiene dos hijas: abajo una negra, donde mpv dibuja por su
//! cuenta con Direct3D, y encima la interfaz web con fondo transparente. El dibujo
//! con OpenGL de Linux está en video.rs.

use std::error::Error;
use std::sync::atomic::{AtomicBool, Ordering};

use orbit_player::{PlayerState, Status};
use tauri::{PhysicalSize, WebviewWindow, WindowEvent};
use windows::core::w;
use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
use windows::Win32::Graphics::Dwm::{DwmEnableBlurBehindWindow, DWM_BB_ENABLE, DWM_BLURBEHIND};
use windows::Win32::Graphics::Gdi::{GetStockObject, BLACK_BRUSH, HBRUSH};
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::System::Power::{
    SetThreadExecutionState, ES_CONTINUOUS, ES_DISPLAY_REQUIRED, ES_SYSTEM_REQUIRED,
};
use windows::Win32::UI::WindowsAndMessaging::{
    CreateWindowExW, DefWindowProcW, RegisterClassW, SetWindowPos, HWND_BOTTOM, SWP_NOACTIVATE,
    WINDOW_EX_STYLE, WNDCLASSW, WS_CHILD, WS_CLIPCHILDREN, WS_DISABLED,
    WS_VISIBLE,
};

/// Crea la ventana del video y devuelve su identificador, que es lo que pide mpv.
/// Se llama en el hilo de la interfaz.
pub fn create(window: &WebviewWindow) -> Result<isize, Box<dyn Error>> {
    let parent = window.hwnd()?;
    let class = w!("OrbitVideo");
    // SAFETY: `parent` existe mientras Orbit está abierto, y las cadenas son fijas.
    let screen = unsafe {
        // Tauri hace transparente toda la ventana, y el negro dejaría ver el
        // escritorio. Aquí solo tiene que ser transparente la interfaz.
        DwmEnableBlurBehindWindow(
            parent,
            &DWM_BLURBEHIND {
                dwFlags: DWM_BB_ENABLE,
                fEnable: false.into(),
                ..DWM_BLURBEHIND::default()
            },
        )?;
        let instance = GetModuleHandleW(None)?.into();
        RegisterClassW(&WNDCLASSW {
            lpfnWndProc: Some(procedure),
            hInstance: instance,
            hbrBackground: HBRUSH(GetStockObject(BLACK_BRUSH).0),
            lpszClassName: class,
            ..WNDCLASSW::default()
        });
        CreateWindowExW(
            WINDOW_EX_STYLE::default(),
            class,
            None,
            // Desactivada: el ratón y el teclado son de la interfaz. Sin
            // `WS_CLIPSIBLINGS`, que recorta lo que tapa otra ventana: la interfaz la
            // tapa entera, aunque sea transparente, y el video no se vería.
            WS_CHILD | WS_VISIBLE | WS_DISABLED | WS_CLIPCHILDREN,
            0,
            0,
            0,
            0,
            Some(parent),
            None,
            Some(instance),
            None,
        )?
    };
    let screen = screen.0 as isize;
    fit(screen, window.inner_size()?);
    window.on_window_event(move |event| {
        if let WindowEvent::Resized(size) = event {
            fit(screen, *size);
        }
    });
    Ok(screen)
}

/// Ocupa toda la ventana, siempre por debajo de la interfaz.
fn fit(screen: isize, size: PhysicalSize<u32>) {
    // Minimizada mide cero.
    let (Ok(width @ 1..), Ok(height @ 1..)) =
        (i32::try_from(size.width), i32::try_from(size.height))
    else {
        return;
    };
    let screen = HWND(screen as *mut _);
    // SAFETY: si la ventana ya se cerró, Windows solo responde con un error.
    let moved = unsafe {
        SetWindowPos(
            screen,
            Some(HWND_BOTTOM),
            0,
            0,
            width,
            height,
            SWP_NOACTIVATE,
        )
    };
    if let Err(error) = moved {
        log::warn!("no se pudo ajustar el video a la ventana: {error}");
    }
}

unsafe extern "system" fn procedure(
    window: HWND,
    message: u32,
    wparam: WPARAM,
    lparam: LPARAM,
) -> LRESULT {
    DefWindowProcW(window, message, wparam, lparam)
}

/// Evita que la pantalla se apague mientras se reproduce un video.
pub struct KeepAwake {
    window: WebviewWindow,
    active: AtomicBool,
}

impl KeepAwake {
    #[allow(clippy::unnecessary_wraps)]
    pub fn new(window: &WebviewWindow) -> Result<Self, Box<dyn Error>> {
        Ok(Self {
            window: window.clone(),
            active: AtomicBool::new(false),
        })
    }

    pub fn follow(&self, state: &PlayerState) {
        let playing = state.status == Status::Ready && !state.paused;
        if self.active.swap(playing, Ordering::AcqRel) == playing {
            return;
        }
        // El permiso es del hilo que lo pide: siempre el de la ventana, que no termina.
        let asked = self.window.run_on_main_thread(move || {
            let wanted = if playing {
                ES_CONTINUOUS | ES_DISPLAY_REQUIRED | ES_SYSTEM_REQUIRED
            } else {
                ES_CONTINUOUS
            };
            // SAFETY: sin requisitos.
            if unsafe { SetThreadExecutionState(wanted) }.0 == 0 {
                log::warn!("la pantalla puede apagarse durante el video");
            }
        });
        if let Err(error) = asked {
            log::warn!("la pantalla puede apagarse durante el video: {error}");
        }
    }
}
