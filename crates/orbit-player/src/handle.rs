use std::ffi::{CStr, CString};
use std::ptr;

use libmpv2_sys as sys;

use crate::{Error, Result};

/// Dueño de `mpv_handle`. Se comparte con `Arc`, y mpv se cierra cuando lo
/// suelta el último que lo usa.
pub(crate) struct Handle(pub(crate) *mut sys::mpv_handle);

// SAFETY: la documentación de libmpv permite usar un mpv_handle desde varios
// hilos. La excepción, mpv_wait_event, solo se llama desde el hilo de eventos.
unsafe impl Send for Handle {}
unsafe impl Sync for Handle {}

impl Handle {
    pub(crate) fn create() -> Result<Self> {
        // SAFETY: "C" es una cadena válida. libmpv exige este formato numérico y
        // GTK lo cambia por el del sistema, que en español usa coma decimal.
        unsafe { libc::setlocale(libc::LC_NUMERIC, c"C".as_ptr()) };
        // SAFETY: sin requisitos previos.
        let handle = unsafe { sys::mpv_create() };
        if handle.is_null() {
            return Err(Error::Create);
        }
        Ok(Self(handle))
    }

    pub(crate) fn initialize(&self) -> Result<()> {
        // SAFETY: el puntero es válido mientras exista `self`.
        check("iniciar mpv", unsafe { sys::mpv_initialize(self.0) })
    }

    pub(crate) fn set_option(&self, name: &str, value: &str) -> Result<()> {
        let (c_name, c_value) = (CString::new(name)?, CString::new(value)?);
        // SAFETY: las cadenas viven durante la llamada.
        check(name, unsafe {
            sys::mpv_set_option_string(self.0, c_name.as_ptr(), c_value.as_ptr())
        })
    }

    pub(crate) fn set_property(&self, name: &str, value: &str) -> Result<()> {
        let (c_name, c_value) = (CString::new(name)?, CString::new(value)?);
        // SAFETY: las cadenas viven durante la llamada.
        check(name, unsafe {
            sys::mpv_set_property_string(self.0, c_name.as_ptr(), c_value.as_ptr())
        })
    }

    pub(crate) fn command(&self, args: &[&str]) -> Result<()> {
        let owned = args
            .iter()
            .map(|arg| CString::new(*arg))
            .collect::<std::result::Result<Vec<_>, _>>()?;
        let mut pointers: Vec<_> = owned.iter().map(|arg| arg.as_ptr()).collect();
        pointers.push(ptr::null());
        // SAFETY: la lista termina en nulo y sus cadenas viven en `owned`.
        check(args.first().copied().unwrap_or_default(), unsafe {
            sys::mpv_command(self.0, pointers.as_mut_ptr())
        })
    }

    pub(crate) fn observe(&self, name: &str, format: sys::mpv_format) -> Result<()> {
        let c_name = CString::new(name)?;
        // SAFETY: mpv copia el nombre.
        check(name, unsafe {
            sys::mpv_observe_property(self.0, 0, c_name.as_ptr(), format)
        })
    }

    pub(crate) fn request_log(&self, level: &str) -> Result<()> {
        let level = CString::new(level)?;
        // SAFETY: la cadena vive durante la llamada.
        check("registro", unsafe {
            sys::mpv_request_log_messages(self.0, level.as_ptr())
        })
    }
}

impl Drop for Handle {
    fn drop(&mut self) {
        // SAFETY: es la última referencia. RenderContext también guarda una, así
        // que el contexto de dibujo ya se liberó, como pide libmpv.
        unsafe { sys::mpv_terminate_destroy(self.0) };
    }
}

pub(crate) fn check(action: &str, code: i32) -> Result<()> {
    if code >= 0 {
        return Ok(());
    }
    Err(Error::Mpv {
        action: action.to_owned(),
        message: error_text(code),
    })
}

pub(crate) fn error_text(code: i32) -> String {
    // SAFETY: mpv devuelve una cadena estática para cualquier código.
    unsafe { CStr::from_ptr(sys::mpv_error_string(code)) }
        .to_string_lossy()
        .into_owned()
}
