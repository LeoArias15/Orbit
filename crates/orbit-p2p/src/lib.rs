//! Módulo P2P de Orbit.
//!
//! Solo reproduce torrents del catálogo que viene dentro de este módulo: obras
//! con autor, licencia y prueba de esa licencia. No hay forma de pasarle un
//! enlace magnet ni un archivo `.torrent`: lo único que acepta es el hash de una
//! obra del catálogo, y el `.torrent` lo pone él.
//!
//! La reproducción corre en un proceso aparte, que se cierra al dejar el video.
//! Ver docs/P2P.md.

mod catalogue;
mod engine;
mod process;
#[cfg_attr(windows, path = "sandbox_windows.rs")]
mod sandbox;
mod server;

pub use catalogue::{Catalogue, License, Work};
pub use process::{clean, run_process, Limits, Playback, PROCESS_ARG};
