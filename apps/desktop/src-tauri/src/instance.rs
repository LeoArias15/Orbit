//! Una sola ventana de Orbit en Windows: dos a la vez se pisarían la biblioteca. En
//! Linux de esto se encarga GTK.

use windows::core::w;
use windows::Win32::UI::WindowsAndMessaging::{
    FindWindowW, IsIconic, SetForegroundWindow, ShowWindow, SW_RESTORE,
};

/// Trae al frente la ventana que ya está abierta. `false` si no hay ninguna.
pub fn raise() -> bool {
    // SAFETY: el nombre es fijo, y una ventana que se cierre a la vez solo hace que
    // las demás llamadas no tengan efecto.
    unsafe {
        // El mismo `windowClassname` que en tauri.conf.json.
        let Ok(window) = FindWindowW(w!("OrbitWindow"), None) else {
            return false;
        };
        if IsIconic(window).as_bool() {
            let _ = ShowWindow(window, SW_RESTORE);
        }
        let _ = SetForegroundWindow(window);
        true
    }
}
