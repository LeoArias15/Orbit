#[cfg(not(target_os = "linux"))]
compile_error!("Orbit solo funciona en Linux por ahora");

mod addon_http;
mod cast;
mod commands;
mod device;
mod intro;
mod library_file;
mod links;
mod media;
mod notices;
mod p2p;
mod source_check;
mod tmdb;
mod updates;
mod video;

use std::sync::Arc;

use orbit_player::{Player, PlayerEvent};
use tauri::{Emitter, Manager};

fn main() {
    env_logger::Builder::from_env(env_logger::Env::default().default_filter_or("warn")).init();

    if std::env::args().nth(1).as_deref() == Some(orbit_p2p::PROCESS_ARG) {
        if let Err(error) = orbit_p2p::run_process() {
            log::error!("módulo P2P: {error:#}");
            std::process::exit(1);
        }
        return;
    }

    if std::env::args().nth(1).as_deref() == Some(notices::ARG) {
        if let Err(error) = notices::run() {
            log::error!("avisos: {error}");
            std::process::exit(1);
        }
        return;
    }

    tauri::Builder::default()
        .plugin(tauri_plugin_store::Builder::new().build())
        .manage(addon_http::client())
        .manage(library_file::WriteLock::default())
        .manage(updates::Updates::default())
        .invoke_handler(tauri::generate_handler![
            addon_http::fetch_addon_json,
            cast::cast_find,
            cast::cast_open,
            cast::cast_order,
            cast::cast_close,
            device::device_info,
            source_check::check_source,
            library_file::read_library,
            library_file::write_library,
            library_file::backup_library,
            intro::find_intro,
            links::open_link,
            media::media_show,
            notices::save_followed,
            tmdb::tmdb_ready,
            tmdb::tmdb_get,
            updates::update_check,
            updates::update_install,
            updates::update_restart,
            p2p::p2p_overview,
            p2p::p2p_configure,
            p2p::p2p_open,
            p2p::p2p_close,
            commands::player_load,
            commands::player_configure,
            commands::player_stop,
            commands::player_set_paused,
            commands::player_seek,
            commands::player_set_volume,
            commands::player_set_muted,
            commands::player_set_audio,
            commands::player_set_subtitle,
            commands::player_add_subtitle,
            commands::player_set_subtitle_delay,
            commands::player_set_subtitle_scale,
            commands::player_set_subtitle_position,
        ])
        .setup(|app| {
            let window = app.get_webview_window("main").ok_or("falta la ventana")?;
            app.manage(video::KeepAwake::new(&window)?);
            app.manage(cast::Cast::default());
            let handle = app.handle().clone();
            app.manage(media::MediaControls::new(app.handle())?);
            let player = Arc::new(Player::new(move |event| {
                if let PlayerEvent::State { state } = &event {
                    handle.state::<video::KeepAwake>().follow(state);
                    handle.state::<media::MediaControls>().follow(state);
                }
                if let Err(error) = handle.emit("player", &event) {
                    log::error!("no se pudo avisar a la interfaz: {error}");
                }
            })?);
            video::attach(&window, Arc::clone(&player))?;
            app.manage(player);
            updates::clean(app.handle());
            notices::enable_timer();
            app.manage(p2p::P2p::new(app.handle())?);
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("Orbit no pudo arrancar");
}
