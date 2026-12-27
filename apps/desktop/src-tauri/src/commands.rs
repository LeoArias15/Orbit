//! Órdenes del reproductor. Son `async` para que Tauri no las ejecute en el hilo
//! que dibuja: algunas esperan a mpv y congelarían la ventana.

use std::collections::HashMap;
use std::sync::Arc;

use orbit_player::{Options, Player, Source};
use tauri::State;

type PlayerState<'a> = State<'a, Arc<Player>>;
type CommandResult = Result<(), String>;

fn reply(result: orbit_player::Result<()>) -> CommandResult {
    result.map_err(|error| error.to_string())
}

#[tauri::command(async)]
pub fn player_load(
    player: PlayerState<'_>,
    url: String,
    headers: HashMap<String, String>,
    start: f64,
    languages: Vec<String>,
    subtitle_languages: Vec<String>,
) -> CommandResult {
    reply(player.load(&Source {
        url,
        headers: headers.into_iter().collect(),
        start,
        languages,
        subtitle_languages,
    }))
}

#[tauri::command(async)]
pub fn player_configure(player: PlayerState<'_>, options: Options) -> CommandResult {
    reply(player.configure(&options))
}

#[tauri::command(async)]
pub fn player_stop(player: PlayerState<'_>) -> CommandResult {
    reply(player.stop())
}

#[tauri::command(async)]
pub fn player_set_paused(player: PlayerState<'_>, paused: bool) -> CommandResult {
    reply(player.set_paused(paused))
}

#[tauri::command(async)]
pub fn player_seek(player: PlayerState<'_>, seconds: f64) -> CommandResult {
    reply(player.seek(seconds))
}

#[tauri::command(async)]
pub fn player_set_volume(player: PlayerState<'_>, volume: f64) -> CommandResult {
    reply(player.set_volume(volume))
}

#[tauri::command(async)]
pub fn player_set_muted(player: PlayerState<'_>, muted: bool) -> CommandResult {
    reply(player.set_muted(muted))
}

#[tauri::command(async)]
pub fn player_set_audio(player: PlayerState<'_>, id: i64) -> CommandResult {
    reply(player.set_audio_track(id))
}

#[tauri::command(async)]
pub fn player_set_subtitle(player: PlayerState<'_>, id: Option<i64>) -> CommandResult {
    reply(player.set_subtitle_track(id))
}

#[tauri::command(async)]
pub fn player_add_subtitle(
    player: PlayerState<'_>,
    url: String,
    title: String,
    language: String,
) -> CommandResult {
    reply(player.add_subtitle(&url, &title, &language))
}

#[tauri::command(async)]
pub fn player_set_subtitle_delay(player: PlayerState<'_>, seconds: f64) -> CommandResult {
    reply(player.set_subtitle_delay(seconds))
}

#[tauri::command(async)]
pub fn player_set_subtitle_scale(player: PlayerState<'_>, scale: f64) -> CommandResult {
    reply(player.set_subtitle_scale(scale))
}

#[tauri::command(async)]
pub fn player_set_subtitle_position(player: PlayerState<'_>, percent: u32) -> CommandResult {
    reply(player.set_subtitle_position(percent))
}
