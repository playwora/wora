//! Tauri commands and app setup. Playback lives in `player`, tags in `library`.

mod library;
mod player;

use library::{read_metadata, TrackMetadata};
use player::{PlayerHandle, PlayerState};
use specta::specta;
#[cfg(debug_assertions)]
use specta_typescript::Typescript;
use std::{
    sync::{
        atomic::{AtomicUsize, Ordering},
        Mutex,
    },
    thread,
};
use tauri::{command, AppHandle, State};
#[cfg(debug_assertions)]
use tauri_specta::{collect_commands, Builder};

#[command]
#[specta]
async fn play(app: AppHandle, player_state: State<'_, PlayerState>) -> Result<String, String> {
    let mut player_guard = player_state
        .lock()
        .map_err(|e| format!("Lock error: {}", e))?;

    if player_guard.is_none() {
        *player_guard = Some(PlayerHandle::new(app)?);
    }

    if let Some(player) = player_guard.as_ref() {
        player.play()?;
        Ok("playing".into())
    } else {
        Err("Failed to initialize player".into())
    }
}

#[command]
#[specta]
async fn pause(player_state: State<'_, PlayerState>) -> Result<String, String> {
    let player_guard = player_state
        .lock()
        .map_err(|e| format!("Lock error: {}", e))?;

    if let Some(player) = player_guard.as_ref() {
        player.pause()?;
        Ok("paused".into())
    } else {
        Err("Player not initialized".into())
    }
}

#[command]
#[specta]
async fn seek(player_state: State<'_, PlayerState>, seek_time: f64) -> Result<String, String> {
    // `Duration::from_secs_f64` panics on negative and non-finite input.
    if !seek_time.is_finite() || seek_time < 0.0 {
        return Err(format!("Invalid seek position: {}", seek_time));
    }

    let player_guard = player_state
        .lock()
        .map_err(|e| format!("Lock error: {}", e))?;

    if let Some(player) = player_guard.as_ref() {
        player.seek(seek_time)?;
        Ok("seeked".into())
    } else {
        Err("Player not initialized".into())
    }
}

#[command]
#[specta]
async fn position(player_state: State<'_, PlayerState>) -> Result<f64, String> {
    let player_guard = player_state
        .lock()
        .map_err(|e| format!("Lock error: {}", e))?;

    if let Some(player) = player_guard.as_ref() {
        Ok(player.position()?)
    } else {
        Err("Player not initialized".into())
    }
}

#[command]
#[specta]
async fn volume(
    app: AppHandle,
    player_state: State<'_, PlayerState>,
    level: f64,
) -> Result<String, String> {
    if !level.is_finite() {
        return Err(format!("Invalid volume level: {}", level));
    }

    let mut player_guard = player_state
        .lock()
        .map_err(|e| format!("Lock error: {}", e))?;

    // Bring the player up as `play` and `append` do, rather than dropping the setting.
    if player_guard.is_none() {
        *player_guard = Some(PlayerHandle::new(app)?);
    }

    if let Some(player) = player_guard.as_ref() {
        player.volume(level)?;
        Ok("volume set".into())
    } else {
        Err("Player not initialized".into())
    }
}

#[command]
#[specta]
async fn next(player_state: State<'_, PlayerState>) -> Result<String, String> {
    let player_guard = player_state
        .lock()
        .map_err(|e| format!("Lock error: {}", e))?;

    if let Some(player) = player_guard.as_ref() {
        player.next()?;
        Ok("skipped".into())
    } else {
        Err("Player not initialized".into())
    }
}

#[command]
#[specta]
async fn previous(player_state: State<'_, PlayerState>) -> Result<String, String> {
    let player_guard = player_state
        .lock()
        .map_err(|e| format!("Lock error: {}", e))?;

    if let Some(player) = player_guard.as_ref() {
        player.previous()?;
        Ok("rewound".into())
    } else {
        Err("Player not initialized".into())
    }
}

#[command]
#[specta]
async fn append(
    app: AppHandle,
    player_state: State<'_, PlayerState>,
    paths: Vec<String>,
) -> Result<String, String> {
    let mut player_guard = player_state
        .lock()
        .map_err(|e| format!("Lock error: {}", e))?;

    if player_guard.is_none() {
        *player_guard = Some(PlayerHandle::new(app)?);
    }

    if let Some(player) = player_guard.as_ref() {
        player.append(paths)?;
        Ok("enqueued".into())
    } else {
        Err("Player not initialized".into())
    }
}

#[command]
#[specta]
async fn metadata(
    app: AppHandle,
    path: String,
    cover: Option<bool>,
) -> Result<TrackMetadata, String> {
    read_metadata(&app, path, cover.unwrap_or(false))
}

#[command]
#[specta]
async fn read(app: AppHandle, paths: Vec<String>) -> Result<Vec<TrackMetadata>, String> {
    // Disk-bound, ~150ms per file cold; fan out so the device isn't idle between reads.
    let workers = thread::available_parallelism()
        .map(|n| n.get().min(8))
        .unwrap_or(4)
        .min(paths.len().max(1));

    let next = AtomicUsize::new(0);
    let slots: Vec<Mutex<Option<Result<TrackMetadata, String>>>> =
        paths.iter().map(|_| Mutex::new(None)).collect();

    thread::scope(|scope| {
        for _ in 0..workers {
            scope.spawn(|| loop {
                let index = next.fetch_add(1, Ordering::Relaxed);
                let Some(path) = paths.get(index) else { return };
                let result = read_metadata(&app, path.clone(), true);
                *slots[index].lock().unwrap() = Some(result);
            });
        }
    });

    slots
        .into_iter()
        .map(|slot| slot.into_inner().unwrap().expect("every slot is filled"))
        .collect()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[cfg(debug_assertions)]
    let builder = Builder::<tauri::Wry>::new().commands(collect_commands![
        read, play, pause, metadata, seek, position, volume, next, previous, append
    ]);

    #[cfg(debug_assertions)]
    builder
        .export(Typescript::default(), "../bindings.ts")
        .expect("Failed to export typescript bindings");

    tauri::Builder::default()
        .plugin(tauri_plugin_sql::Builder::new().build())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_dialog::init())
        .manage(PlayerState::default())
        .invoke_handler(tauri::generate_handler![
            read, play, pause, metadata, seek, position, volume, next, previous, append
        ])
        .setup(|app| {
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
