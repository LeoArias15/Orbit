use std::ffi::{c_char, c_int, c_void, CStr};
use std::ptr;
use std::sync::Arc;

use libmpv2_sys as sys;

use crate::handle::{check, Handle};
use crate::{Player, Result};

/// Conexión con el servidor gráfico. libmpv la necesita para decodificar con la
/// tarjeta de video sin copiar cada imagen.
#[derive(Debug, Clone, Copy)]
pub enum NativeDisplay {
    Wayland(*mut c_void),
    X11(*mut c_void),
    Unknown,
}

type ProcLoader = Box<dyn Fn(&CStr) -> *mut c_void>;
type UpdateCallback = Box<dyn Fn() + Send + Sync>;

/// Dibuja el video en un contexto OpenGL ajeno.
///
/// No es `Send`: solo se usa en el hilo dueño del contexto OpenGL.
pub struct RenderContext {
    context: *mut sys::mpv_render_context,
    // libmpv guarda punteros a estas dos funciones.
    _loader: Box<ProcLoader>,
    _on_update: Box<UpdateCallback>,
    _handle: Arc<Handle>,
}

impl RenderContext {
    /// `on_update` avisa, desde cualquier hilo, de que hay una imagen nueva. No
    /// debe llamar al reproductor.
    ///
    /// # Safety
    ///
    /// Debe haber un contexto OpenGL activo en este hilo, y el mismo debe estar
    /// activo al llamar a [`Self::render`] y al soltar este valor. `display` debe
    /// seguir siendo válido hasta entonces.
    pub unsafe fn new(
        player: &Player,
        display: NativeDisplay,
        loader: impl Fn(&CStr) -> *mut c_void + 'static,
        on_update: impl Fn() + Send + Sync + 'static,
    ) -> Result<Self> {
        let loader: Box<ProcLoader> = Box::new(Box::new(loader));
        let on_update: Box<UpdateCallback> = Box::new(Box::new(on_update));
        let mut init = sys::mpv_opengl_init_params {
            get_proc_address: Some(load_proc),
            get_proc_address_ctx: ptr::from_ref::<ProcLoader>(&loader).cast_mut().cast(),
        };
        let mut params = vec![
            sys::mpv_render_param {
                type_: sys::mpv_render_param_type_MPV_RENDER_PARAM_API_TYPE,
                data: sys::MPV_RENDER_API_TYPE_OPENGL.as_ptr().cast_mut().cast(),
            },
            sys::mpv_render_param {
                type_: sys::mpv_render_param_type_MPV_RENDER_PARAM_OPENGL_INIT_PARAMS,
                data: ptr::from_mut(&mut init).cast(),
            },
        ];
        match display {
            NativeDisplay::Wayland(data) => params.push(sys::mpv_render_param {
                type_: sys::mpv_render_param_type_MPV_RENDER_PARAM_WL_DISPLAY,
                data,
            }),
            NativeDisplay::X11(data) => params.push(sys::mpv_render_param {
                type_: sys::mpv_render_param_type_MPV_RENDER_PARAM_X11_DISPLAY,
                data,
            }),
            NativeDisplay::Unknown => {}
        }
        params.push(end_of_params());

        let handle = Arc::clone(player.handle());
        let mut context = ptr::null_mut();
        check(
            "preparar el video",
            sys::mpv_render_context_create(&mut context, handle.0, params.as_mut_ptr()),
        )?;
        sys::mpv_render_context_set_update_callback(
            context,
            Some(notify_update),
            ptr::from_ref::<UpdateCallback>(&on_update)
                .cast_mut()
                .cast(),
        );
        Ok(Self {
            context,
            _loader: loader,
            _on_update: on_update,
            _handle: handle,
        })
    }

    /// Dibuja la imagen actual en `framebuffer`, con el tamaño en píxeles reales.
    pub fn render(&self, framebuffer: i32, width: i32, height: i32) -> Result<()> {
        let mut target = sys::mpv_opengl_fbo {
            fbo: framebuffer,
            w: width,
            h: height,
            internal_format: 0,
        };
        let mut flip: c_int = 1;
        let mut params = [
            sys::mpv_render_param {
                type_: sys::mpv_render_param_type_MPV_RENDER_PARAM_OPENGL_FBO,
                data: ptr::from_mut(&mut target).cast(),
            },
            sys::mpv_render_param {
                type_: sys::mpv_render_param_type_MPV_RENDER_PARAM_FLIP_Y,
                data: ptr::from_mut(&mut flip).cast(),
            },
            end_of_params(),
        ];
        // SAFETY: el contexto es válido y quien llama cumple lo pedido en `new`.
        check("dibujar el video", unsafe {
            sys::mpv_render_context_render(self.context, params.as_mut_ptr())
        })
    }
}

impl Drop for RenderContext {
    fn drop(&mut self) {
        // SAFETY: después de esto libmpv ya no llama a las funciones guardadas.
        unsafe { sys::mpv_render_context_free(self.context) };
    }
}

fn end_of_params() -> sys::mpv_render_param {
    sys::mpv_render_param {
        type_: sys::mpv_render_param_type_MPV_RENDER_PARAM_INVALID,
        data: ptr::null_mut(),
    }
}

unsafe extern "C" fn load_proc(context: *mut c_void, name: *const c_char) -> *mut c_void {
    let loader = &*context.cast::<ProcLoader>();
    loader(CStr::from_ptr(name))
}

unsafe extern "C" fn notify_update(context: *mut c_void) {
    let on_update = &*context.cast::<UpdateCallback>();
    on_update();
}
