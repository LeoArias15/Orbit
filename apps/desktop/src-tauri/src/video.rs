//! Coloca el video dentro de la ventana, debajo de la interfaz.
//!
//! La ventana queda así: un `GtkOverlay` con un `GtkGLArea`, donde dibuja
//! libmpv, y encima la interfaz web con fondo transparente. A diferencia de
//! entregar una ventana a mpv, esto también funciona en Wayland.

use std::cell::RefCell;
use std::error::Error;
use std::ffi::{c_char, c_void, CStr};
use std::rc::Rc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;

use gtk::glib::object::ObjectType;
use gtk::glib::{self, SendWeakRef};
use gtk::prelude::*;
use libloading::Library;
use orbit_player::{NativeDisplay, Player, PlayerState, RenderContext, Status};
use tauri::WebviewWindow;

type SetupResult<T> = Result<T, Box<dyn Error>>;

pub fn attach(window: &WebviewWindow, player: Arc<Player>) -> SetupResult<()> {
    let content = window.default_vbox()?;
    let webview = content
        .children()
        .into_iter()
        .next_back()
        .ok_or("la ventana no tiene interfaz")?;

    let area = gtk::GLArea::new();
    area.set_auto_render(false);
    connect_drawing(&area, player);

    let overlay = gtk::Overlay::new();
    content.remove(&webview);
    overlay.add(&area);
    overlay.add_overlay(&webview);
    content.pack_start(&overlay, true, true, 0);
    overlay.show_all();
    webview.grab_focus();
    Ok(())
}

struct Drawing {
    context: RenderContext,
    gl: GlLoader,
}

fn connect_drawing(area: &gtk::GLArea, player: Arc<Player>) {
    let drawing: Rc<RefCell<Option<Drawing>>> = Rc::default();

    let on_realize = {
        let drawing = Rc::clone(&drawing);
        move |area: &gtk::GLArea| match start_drawing(area, &player) {
            Ok(started) => *drawing.borrow_mut() = Some(started),
            Err(error) => log::error!("no se puede mostrar video: {error}"),
        }
    };
    if area.is_realized() {
        on_realize(area);
    }
    area.connect_realize(on_realize);

    area.connect_unrealize({
        let drawing = Rc::clone(&drawing);
        move |area| {
            area.make_current();
            drawing.borrow_mut().take();
        }
    });

    area.connect_render(move |area, _| {
        if let Some(drawing) = drawing.borrow().as_ref() {
            let scale = area.scale_factor();
            let (width, height) = (area.allocated_width(), area.allocated_height());
            let framebuffer = drawing.gl.current_framebuffer();
            if let Err(error) = drawing
                .context
                .render(framebuffer, width * scale, height * scale)
            {
                log::error!("{error}");
            }
        }
        glib::Propagation::Stop
    });
}

fn start_drawing(area: &gtk::GLArea, player: &Player) -> SetupResult<Drawing> {
    area.make_current();
    if let Some(error) = area.error() {
        return Err(error.into());
    }
    let display = native_display(&area.display());
    let gl = GlLoader::new(matches!(display, NativeDisplay::X11(_)))?;

    let weak_area: SendWeakRef<gtk::GLArea> = area.downgrade().into();
    let pending = Arc::new(AtomicBool::new(false));
    let on_update = move || {
        // Basta un aviso en cola, aunque lleguen varias imágenes.
        if pending.swap(true, Ordering::AcqRel) {
            return;
        }
        let (pending, weak_area) = (Arc::clone(&pending), weak_area.clone());
        glib::idle_add_full(glib::Priority::HIGH_IDLE, move || {
            pending.store(false, Ordering::Release);
            if let Some(area) = weak_area.upgrade() {
                area.queue_render();
            }
            glib::ControlFlow::Break
        });
    };
    let loader = gl.clone();
    // SAFETY: GtkGLArea activa este mismo contexto antes de cada `render`, y
    // `unrealize` lo activa antes de soltarlo. La conexión gráfica dura lo que
    // dura el programa.
    let context =
        unsafe { RenderContext::new(player, display, move |name| loader.find(name), on_update)? };
    Ok(Drawing { context, gl })
}

fn native_display(display: &gtk::gdk::Display) -> NativeDisplay {
    let pointer = display.as_ptr();
    // SAFETY: el nombre del tipo confirma que cada conversión es correcta.
    unsafe {
        match display.type_().name() {
            "GdkWaylandDisplay" => NativeDisplay::Wayland(
                gdk_wayland_sys::gdk_wayland_display_get_wl_display(pointer.cast()).cast(),
            ),
            "GdkX11Display" => {
                NativeDisplay::X11(gdk_x11_sys::gdk_x11_display_get_xdisplay(pointer.cast()).cast())
            }
            _ => NativeDisplay::Unknown,
        }
    }
}

type GetProcAddress = unsafe extern "C" fn(*const c_char) -> *mut c_void;

/// Busca funciones de OpenGL con el mismo sistema que usa GTK: GLX en X11 y EGL
/// en Wayland.
#[derive(Clone)]
struct GlLoader {
    get_proc: GetProcAddress,
    get_integer: unsafe extern "C" fn(u32, *mut i32),
    _library: Rc<Library>,
}

impl GlLoader {
    fn new(x11: bool) -> SetupResult<Self> {
        let (file, symbol): (_, &[u8]) = if x11 {
            ("libGLX.so.0", b"glXGetProcAddressARB\0")
        } else {
            ("libEGL.so.1", b"eglGetProcAddress\0")
        };
        // SAFETY: son bibliotecas del sistema, ya cargadas por GTK, y las firmas
        // son las de sus cabeceras. `_library` las mantiene cargadas.
        unsafe {
            let library = Library::new(file)?;
            let get_proc = *library.get::<GetProcAddress>(symbol)?;
            let get_integer = get_proc(c"glGetIntegerv".as_ptr());
            if get_integer.is_null() {
                return Err("OpenGL no está disponible".into());
            }
            Ok(Self {
                get_proc,
                get_integer: std::mem::transmute::<*mut c_void, unsafe extern "C" fn(u32, *mut i32)>(
                    get_integer,
                ),
                _library: Rc::new(library),
            })
        }
    }

    fn find(&self, name: &CStr) -> *mut c_void {
        // SAFETY: `name` es una cadena válida.
        unsafe { (self.get_proc)(name.as_ptr()) }
    }

    fn current_framebuffer(&self) -> i32 {
        const DRAW_FRAMEBUFFER_BINDING: u32 = 0x8CA6;
        let mut framebuffer = 0;
        // SAFETY: se llama al dibujar, con el contexto activo.
        unsafe { (self.get_integer)(DRAW_FRAMEBUFFER_BINDING, &mut framebuffer) };
        framebuffer
    }
}

/// Evita que la pantalla se apague mientras se reproduce un video.
pub struct KeepAwake {
    window: SendWeakRef<gtk::ApplicationWindow>,
    active: AtomicBool,
}

thread_local! {
    /// Permiso vigente. Solo se usa en el hilo de GTK.
    static INHIBITION: RefCell<Option<u32>> = const { RefCell::new(None) };
}

impl KeepAwake {
    pub fn new(window: &WebviewWindow) -> SetupResult<Self> {
        Ok(Self {
            window: window.gtk_window()?.downgrade().into(),
            active: AtomicBool::new(false),
        })
    }

    pub fn follow(&self, state: &PlayerState) {
        let playing = state.status == Status::Ready && !state.paused;
        if self.active.swap(playing, Ordering::AcqRel) == playing {
            return;
        }
        let window = self.window.clone();
        glib::idle_add_full(glib::Priority::DEFAULT, move || {
            if let Some(window) = window.upgrade() {
                inhibit(&window, playing);
            }
            glib::ControlFlow::Break
        });
    }
}

fn inhibit(window: &gtk::ApplicationWindow, playing: bool) {
    let Some(application) = window.application() else {
        log::warn!("la ventana no pertenece a ninguna aplicación de GTK");
        return;
    };
    INHIBITION.with_borrow_mut(|inhibition| {
        if let Some(cookie) = inhibition.take() {
            application.uninhibit(cookie);
        }
        if playing {
            let cookie = application.inhibit(
                Some(window),
                gtk::ApplicationInhibitFlags::IDLE | gtk::ApplicationInhibitFlags::SUSPEND,
                Some("Reproduciendo un video"),
            );
            if cookie == 0 {
                log::warn!("la pantalla puede apagarse durante el video");
            } else {
                *inhibition = Some(cookie);
            }
        }
    });
}
