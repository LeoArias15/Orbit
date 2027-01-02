//! Motor de reproducción de Orbit.
//!
//! Envuelve libmpv con una interfaz pequeña y segura: [`Player`] controla la
//! reproducción y [`RenderContext`] dibuja el video en un contexto OpenGL que
//! aporta la aplicación.

mod converter;
mod handle;
mod player;
mod render;
mod state;

pub use converter::{Conversion, Converter, Subtitle};
pub use player::{Options, Player, Source};
pub use render::{NativeDisplay, RenderContext};
pub use state::{PlayerEvent, PlayerState, Status, Track, TrackKind};

#[derive(Debug, thiserror::Error)]
pub enum Error {
    #[error("no se pudo iniciar el motor de reproducción")]
    Create,
    #[error("dirección no válida: solo se admiten enlaces http y https")]
    InvalidUrl,
    #[error("cabecera HTTP no válida")]
    InvalidHeader,
    #[error("el texto contiene un carácter nulo")]
    InvalidText(#[from] std::ffi::NulError),
    #[error("{action}: {message}")]
    Mpv { action: String, message: String },
}

pub type Result<T> = std::result::Result<T, Error>;
