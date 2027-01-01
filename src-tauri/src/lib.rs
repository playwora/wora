// @hiaaryan: Tauri commands and app setup. Playback lives in `player`, tags in `library`.

mod analysis;
mod discord;
mod hog;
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

use analysis::Analysis;
use library::{read_metadata, Details, Found, TrackMetadata};
use player::{Output, PlayerCommand, PlayerHandle, PlayerState, QueueSnapshot, Repeat, Signal};
#[cfg(debug_assertions)]
use specta_typescript::Typescript;
use std::{
    fmt::{Debug, Display},
    sync::{
        atomic::{AtomicUsize, Ordering},
        mpsc::Sender,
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

// @hiaaryan: The few that ask it something wait on the answer, and never bring it up to ask.
fn request<T>(
    state: &State<'_, PlayerState>,
    command: impl FnOnce(Sender<T>) -> PlayerCommand,
) -> Result<T, String> {
    with_player(state, None, |player| player.request(command))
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

    request(&player_state, |reply| PlayerCommand::Seek(position, reply))?
}

#[command]
async fn position(player_state: State<'_, PlayerState>) -> Result<f64, String> {
    request(&player_state, PlayerCommand::Position)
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

#[command]
async fn jump(player_state: State<'_, PlayerState>, index: u32) -> Result<(), String> {
    send(&player_state, None, PlayerCommand::Jump(index as usize))
}

#[command]
async fn outputs() -> Vec<Output> {
    player::outputs()
}

// @hiaaryan: Raw bytes, which reach the page as a buffer and not as a list of numbers.
#[command]
async fn scope(end: f64) -> tauri::ipc::Response {
    tauri::ipc::Response::new(player::scope(end))
}

// @hiaaryan: Each band's gain in decibels, lowest first. One that is not a number would stay
// in the filters for good.
#[command]
async fn equalize(gains: Vec<f64>) -> Result<(), String> {
    if !gains.iter().all(|gain| gain.is_finite()) {
        return Err(format!("Invalid gains: {gains:?}"));
    }

    player::equalize(&gains);
    Ok(())
}

// @hiaaryan: Whether tracks play at the level their ReplayGain tags ask for.
#[command]
async fn replaygain(on: bool) {
    player::REPLAYGAIN.store(on, Ordering::Relaxed);
}

// @hiaaryan: Brought up like `volume` does, so a setting sent before the first track is kept.
#[command]
async fn output(
    app: AppHandle,
    player_state: State<'_, PlayerState>,
    device: Option<String>,
    exclusive: bool,
) -> Result<(), String> {
    let command = PlayerCommand::Output { device, exclusive };
    send(&player_state, Some(app), command)
}

// @hiaaryan: Adds to the end of the queue, behind whatever is already there.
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

// @hiaaryan: Reorders what comes after the track playing, which carries on untouched.
#[command]
async fn upcoming(player_state: State<'_, PlayerState>, paths: Vec<String>) -> Result<(), String> {
    send(&player_state, None, PlayerCommand::Upcoming(paths))
}

// @hiaaryan: Brought up like `volume` does, so a setting sent before the first track is kept.
#[command]
async fn repeat(
    app: AppHandle,
    player_state: State<'_, PlayerState>,
    mode: Repeat,
    upcoming: Option<Vec<String>>,
) -> Result<(), String> {
    let command = PlayerCommand::Repeat(mode, upcoming);
    send(&player_state, Some(app), command)
}

// @hiaaryan: What is queued, plus the index playing now; paths are resolved by the UI.
#[command]
async fn queue(player_state: State<'_, PlayerState>) -> Result<QueueSnapshot, String> {
    request(&player_state, PlayerCommand::Queue)
}

// @hiaaryan: What the sound passes through on its way out, or nothing before the first track.
#[command]
async fn signal(player_state: State<'_, PlayerState>) -> Result<Option<Signal>, String> {
    request(&player_state, PlayerCommand::Signal)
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
async fn details(path: String) -> Result<Details, String> {
    library::details(&path)
}

// @hiaaryan: Started and left, as a whole library takes minutes and says how far along it
// is. With no folders, the run under way is stopped.
#[command]
async fn analyse(app: AppHandle, folders: Vec<String>) {
    if folders.is_empty() {
        return analysis::stop();
    }
    let folders = folders.into_iter().map(Into::into).collect();
    thread::spawn(move || analysis::run(&app, folders));
}

// @hiaaryan: Every file heard so far, by its path.
#[command]
async fn audit() -> Vec<(String, Analysis)> {
    analysis::all()
}

#[command]
async fn walk(folder: String) -> Vec<Found> {
    library::walk(folder.into())
}

// @hiaaryan: The tags of every file that could be read. One that could not is left out and
// logged: a single bad file, or one still being copied in, must not fail the rest.
#[command]
async fn read(app: AppHandle, paths: Vec<String>) -> Vec<TrackMetadata> {
    // @hiaaryan: Disk-bound, ~150ms per file cold; fan out so the device isn't idle between reads.
    let workers = thread::available_parallelism()
        .map_or(4, |n| n.get().min(8))
        .min(paths.len().max(1));

    let next = AtomicUsize::new(0);
    let slots: Vec<OnceLock<Option<TrackMetadata>>> =
        paths.iter().map(|_| OnceLock::new()).collect();

    thread::scope(|scope| {
        for _ in 0..workers {
            scope.spawn(|| loop {
                let index = next.fetch_add(1, Ordering::Relaxed);
                let Some(path) = paths.get(index) else { return };
                let _ = slots[index].set(logged(read_metadata(&app, path), "read tags"));
            });
        }
    });

    slots
        .into_iter()
        .filter_map(|slot| slot.into_inner().flatten())
        .collect()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // @hiaaryan: One list builds both the invoke handler and the bindings. Failures come back as
    // values: most calls are not awaited, and a rejection nobody awaits is an unhandled one.
    let builder = Builder::<tauri::Wry>::new()
        .error_handling(ErrorHandlingMode::Result)
        .commands(collect_commands![
            walk, read, play, pause, metadata, seek, position, volume, next, previous, jump,
            append, replace, queue, setup, resizing, fullscreen, awake, outputs, output, scope,
            equalize, upcoming, repeat, replaygain, details, analyse, audit, signal
        ]);

    #[cfg(debug_assertions)]
    builder
        .export(Typescript::default(), "../bindings.ts")
        .expect("Failed to export typescript bindings");

    tauri::Builder::default()
        .plugin(tauri_plugin_sql::Builder::new().build())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_os::init())
        .manage(PlayerState::default())
        .manage(Awake::default())
        .invoke_handler(builder.invoke_handler())
        .setup(|app| {
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(tauri_plugin_log::log::LevelFilter::Info)
                        .build(),
                )?;
            }

            window::install(app.handle());
            analysis::load(app.handle());

            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
