// @hiaaryan: Tauri commands and app setup. Playback lives in `player`, tags in `library`.

mod discord;
mod library;
mod player;
#[cfg(target_os = "macos")]
mod window;

// @hiaaryan: Only macOS has anything to ask the window; everywhere else these are the answers.
#[cfg(not(target_os = "macos"))]
mod window {
    use tauri::AppHandle;

    pub(crate) fn install(_: &AppHandle) {}

    pub(crate) fn toggle_fullscreen(_: &AppHandle) {}

    pub(crate) fn resizing(_: &AppHandle) -> bool {
        false
    }
}

use library::{read_metadata, TrackMetadata};
use player::{PlayerCommand, PlayerHandle, PlayerState, QueueSnapshot};
#[cfg(debug_assertions)]
use specta_typescript::Typescript;
use std::{
    fmt::{Debug, Display},
    sync::{
        atomic::{AtomicUsize, Ordering},
        Mutex, OnceLock,
    },
    thread,
    time::Duration,
};
use tauri::{command, AppHandle, Manager, State};
use tauri_specta::{collect_commands, Builder, ErrorHandlingMode};

// @hiaaryan: For a failure nothing can act on: say what was being done, and carry on.
pub(crate) fn logged<T, E: Debug>(result: Result<T, E>, doing: impl Display) -> Option<T> {
    result
        .map_err(|e| eprintln!("Failed to {doing}: {e:?}"))
        .ok()
}

// @hiaaryan: Runs `action` against the player, bringing it up first when `app` is supplied.
fn with_player<T>(
    state: &State<'_, PlayerState>,
    app: Option<AppHandle>,
    action: impl FnOnce(&PlayerHandle) -> Result<T, String>,
) -> Result<T, String> {
    let mut guard = state.lock().map_err(|e| format!("Lock error: {e}"))?;

    if let (None, Some(app)) = (guard.as_ref(), app) {
        *guard = Some(PlayerHandle::new(app)?);
    }

    action(guard.as_ref().ok_or("Player not initialized")?)
}

// @hiaaryan: Most commands only hand the audio thread something to do and expect nothing back.
fn send(
    state: &State<'_, PlayerState>,
    app: Option<AppHandle>,
    command: PlayerCommand,
) -> Result<(), String> {
    with_player(state, app, |player| player.send(command))
}

#[command]
async fn play(app: AppHandle, player_state: State<'_, PlayerState>) -> Result<(), String> {
    send(&player_state, Some(app), PlayerCommand::Play)
}

#[command]
async fn pause(player_state: State<'_, PlayerState>) -> Result<(), String> {
    send(&player_state, None, PlayerCommand::Pause)
}

#[command]
async fn seek(player_state: State<'_, PlayerState>, seek_time: f64) -> Result<(), String> {
    // @hiaaryan: A `Duration` from here on, so a negative or non-finite time cannot get further.
    let position = Duration::try_from_secs_f64(seek_time)
        .map_err(|e| format!("Invalid seek position {seek_time}: {e}"))?;

    with_player(&player_state, None, |player| {
        player.request(|reply| PlayerCommand::Seek(position, reply))
    })?
}

#[command]
async fn position(player_state: State<'_, PlayerState>) -> Result<f64, String> {
    with_player(&player_state, None, |player| {
        player.request(PlayerCommand::Position)
    })
}

#[command]
async fn volume(
    app: AppHandle,
    player_state: State<'_, PlayerState>,
    level: f64,
) -> Result<(), String> {
    if !level.is_finite() {
        return Err(format!("Invalid volume level: {level}"));
    }

    // @hiaaryan: Brought up like `play` and `append` do, rather than dropping the setting.
    send(&player_state, Some(app), PlayerCommand::Volume(level))
}

#[command]
async fn next(player_state: State<'_, PlayerState>) -> Result<(), String> {
    send(&player_state, None, PlayerCommand::Next)
}

#[command]
async fn previous(player_state: State<'_, PlayerState>) -> Result<(), String> {
    send(&player_state, None, PlayerCommand::Previous)
}

// @hiaaryan: Unused by the UI today; kept deliberately for a future "Add to queue".
#[command]
async fn append(
    app: AppHandle,
    player_state: State<'_, PlayerState>,
    paths: Vec<String>,
) -> Result<(), String> {
    send(&player_state, Some(app), PlayerCommand::Append(paths))
}

// @hiaaryan: Replaces the queue outright: the clicked track, then everything after it.
#[command]
async fn replace(
    app: AppHandle,
    player_state: State<'_, PlayerState>,
    paths: Vec<String>,
) -> Result<(), String> {
    send(&player_state, Some(app), PlayerCommand::Replace(paths))
}

// @hiaaryan: What is queued, plus the index playing now; paths are resolved by the UI.
#[command]
async fn queue(player_state: State<'_, PlayerState>) -> Result<QueueSnapshot, String> {
    with_player(&player_state, None, |player| {
        player.request(PlayerCommand::Queue)
    })
}

// @hiaaryan: Boot is done: drop the splash window and reveal the one behind it.
#[command]
async fn setup(app: AppHandle) -> Result<(), String> {
    if let Some(splash) = app.get_webview_window("splash") {
        splash.close().map_err(|e| e.to_string())?;
    }

    if let Some(main) = app.get_webview_window("main") {
        main.show().map_err(|e| e.to_string())?;
    }

    Ok(())
}

// @hiaaryan: The two below are not async, so they run on the main thread, the only place the
// window may be asked anything.
#[command]
fn resizing(app: AppHandle) -> bool {
    window::resizing(&app)
}

#[command]
fn fullscreen(app: AppHandle) {
    window::toggle_fullscreen(&app);
}

// @hiaaryan: The request to stay awake, held for as long as it sits here; dropping it is how
// it is given back.
#[derive(Default)]
struct Awake(Mutex<Option<keepawake::KeepAwake>>);

// @hiaaryan: Not async either: on Windows the request belongs to the thread that made it, so
// it has to be made and dropped on the same one.
#[command]
fn awake(app: AppHandle, held: State<'_, Awake>, on: bool) {
    let request = on.then(|| {
        logged(
            keepawake::Builder::default()
                .display(true)
                .idle(true)
                .reason("Playing in full screen")
                .app_name(app.package_info().name.clone())
                .app_reverse_domain(app.config().identifier.clone())
                .create(),
            "keep the display awake",
        )
    });

    if let Ok(mut held) = held.0.lock() {
        *held = request.flatten();
    }
}

#[command]
async fn metadata(app: AppHandle, path: String) -> Result<TrackMetadata, String> {
    read_metadata(&app, &path)
}

#[command]
async fn read(app: AppHandle, paths: Vec<String>) -> Result<Vec<TrackMetadata>, String> {
    // @hiaaryan: Disk-bound, ~150ms per file cold; fan out so the device isn't idle between reads.
    let workers = thread::available_parallelism()
        .map_or(4, |n| n.get().min(8))
        .min(paths.len().max(1));

    let next = AtomicUsize::new(0);
    let slots: Vec<OnceLock<Result<TrackMetadata, String>>> =
        paths.iter().map(|_| OnceLock::new()).collect();

    thread::scope(|scope| {
        for _ in 0..workers {
            scope.spawn(|| loop {
                let index = next.fetch_add(1, Ordering::Relaxed);
                let Some(path) = paths.get(index) else { return };
                let _ = slots[index].set(read_metadata(&app, path));
            });
        }
    });

    slots
        .into_iter()
        .map(|slot| slot.into_inner().expect("every slot is filled"))
        .collect()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // @hiaaryan: One list: the same builder produces the invoke handler and the bindings.
    // @hiaaryan: A failed command comes back as a value, not a rejection: most calls are fired
    // and not awaited, and a rejection nobody is waiting for is an unhandled one.
    let builder = Builder::<tauri::Wry>::new()
        .error_handling(ErrorHandlingMode::Result)
        .commands(collect_commands![
            read, play, pause, metadata, seek, position, volume, next, previous, append, replace,
            queue, setup, resizing, fullscreen, awake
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
        .manage(Awake::default())
        .invoke_handler(builder.invoke_handler())
        .setup(|app| {
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }

            window::install(app.handle());

            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
