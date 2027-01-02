//! Módulo P2P de Orbit.
//!
//! Reproduce torrents que traen los Add-ons, si la persona activó P2P.
//! El catálogo que viene dentro de este módulo sigue existiendo: sus
//! obras tienen autor, licencia y prueba de esa licencia, y se señalan
//! como comprobadas. Un torrent de un Add-on que no esté en el catálogo
//! se reproduce sin afirmar nada sobre su licencia.
//!
//! La reproducción corre en un proceso aparte, que se cierra al dejar el video.
//! Ver docs/P2P.md.

mod catalogue;
mod engine;
mod process;
#[cfg_attr(windows, path = "sandbox_windows.rs")]
mod sandbox;
mod server;

pub use catalogue::{inspect_user_torrent, Catalogue, License, TorrentVideo, UserTorrent, Work};
pub use process::{clean, run_process, Limits, Open, Playback, Status, PROCESS_ARG};
