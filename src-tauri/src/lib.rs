// @hiaaryan: Tauri commands and app setup. Playback lives in `player`, tags in `library`.

mod discord;
mod library;
mod player;

use library::{read_metadata, TrackMetadata};
use player::{PlayerHandle, PlayerState, QueueSnapshot};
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
use tauri::{command, AppHandle, Manager, State};
use tauri_specta::{collect_commands, Builder};

// @hiaaryan: Runs `action` against the player, bringing it up first when `app` is supplied.
fn with_player<T>(
    state: &State<'_, PlayerState>,
    app: Option<AppHandle>,
    action: impl FnOnce(&PlayerHandle) -> Result<T, String>,
) -> Result<T, String> {
    let mut guard = state.lock().map_err(|e| format!("Lock error: {}", e))?;

    if let (None, Some(app)) = (guard.as_ref(), app) {
        *guard = Some(PlayerHandle::new(app)?);
    }

    match guard.as_ref() {
        Some(player) => action(player),
        None => Err("Player not initialized".into()),
    }
}

#[command]
#[specta]
async fn play(app: AppHandle, player_state: State<'_, PlayerState>) -> Result<(), String> {
    with_player(&player_state, Some(app), PlayerHandle::play)
}

#[command]
#[specta]
async fn pause(player_state: State<'_, PlayerState>) -> Result<(), String> {
    with_player(&player_state, None, PlayerHandle::pause)
}

#[command]
#[specta]
async fn seek(player_state: State<'_, PlayerState>, seek_time: f64) -> Result<(), String> {
    // @hiaaryan: `Duration::from_secs_f64` panics on negative and non-finite input.
    if !seek_time.is_finite() || seek_time < 0.0 {
        return Err(format!("Invalid seek position: {}", seek_time));
    }

    with_player(&player_state, None, |player| player.seek(seek_time))
}

#[command]
#[specta]
async fn position(player_state: State<'_, PlayerState>) -> Result<f64, String> {
    with_player(&player_state, None, PlayerHandle::position)
}

#[command]
#[specta]
async fn volume(
    app: AppHandle,
    player_state: State<'_, PlayerState>,
    level: f64,
) -> Result<(), String> {
    if !level.is_finite() {
        return Err(format!("Invalid volume level: {}", level));
    }

    // @hiaaryan: Brought up like `play` and `append` do, rather than dropping the setting.
    with_player(&player_state, Some(app), |player| player.volume(level))
}

#[command]
#[specta]
async fn next(player_state: State<'_, PlayerState>) -> Result<(), String> {
    with_player(&player_state, None, PlayerHandle::next)
}

#[command]
#[specta]
async fn previous(player_state: State<'_, PlayerState>) -> Result<(), String> {
    with_player(&player_state, None, PlayerHandle::previous)
}

// @hiaaryan: Unused by the UI today; kept deliberately for a future "Add to queue".
#[command]
#[specta]
async fn append(
    app: AppHandle,
    player_state: State<'_, PlayerState>,
    paths: Vec<String>,
) -> Result<(), String> {
    with_player(&player_state, Some(app), |player| player.append(paths))
}

// @hiaaryan: Replaces the queue outright: the clicked track, then everything after it.
#[command]
#[specta]
async fn replace(
    app: AppHandle,
    player_state: State<'_, PlayerState>,
    paths: Vec<String>,
) -> Result<(), String> {
    with_player(&player_state, Some(app), |player| player.replace(paths))
}

// @hiaaryan: What is queued, plus the index playing now; paths are resolved by the UI.
#[command]
#[specta]
async fn queue(player_state: State<'_, PlayerState>) -> Result<QueueSnapshot, String> {
    with_player(&player_state, None, PlayerHandle::queue)
}

// @hiaaryan: Boot is done: drop the splashscreen and reveal the window behind it.
#[command]
#[specta]
async fn setup(app: AppHandle) -> Result<(), String> {
    if let Some(splash) = app.get_webview_window("splashscreen") {
        splash.close().map_err(|e| e.to_string())?;
    }

    if let Some(main) = app.get_webview_window("main") {
        main.show().map_err(|e| e.to_string())?;
    }

    Ok(())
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
    // @hiaaryan: Disk-bound, ~150ms per file cold; fan out so the device isn't idle between reads.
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
    // @hiaaryan: One list: the same builder produces the invoke handler and the bindings.
    let builder = Builder::<tauri::Wry>::new().commands(collect_commands![
        read,
        play,
        pause,
        metadata,
        seek,
        position,
        volume,
        next,
        previous,
        append,
        replace,
        queue,
        setup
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
        .invoke_handler(builder.invoke_handler())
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
