use base64::Engine;
use lofty::{
    file::{AudioFile, TaggedFileExt},
    prelude::ItemKey,
    probe::Probe,
};
use rodio::{source::EmptyCallback, Decoder, OutputStreamBuilder, Sink};
use serde::Serialize;
use specta::specta;
use specta::Type;
#[cfg(debug_assertions)]
use specta_typescript::Typescript;
use std::{
    fs::File,
    path::Path,
    sync::{
        mpsc::{channel, Sender},
        Arc, Mutex,
    },
    thread,
    time::Duration,
};
use tauri::{command, AppHandle, Emitter, State};
#[cfg(debug_assertions)]
use tauri_specta::{collect_commands, Builder};

#[derive(Debug, Serialize, Type)]
pub struct AlbumTags {
    pub name: String,
    pub artist: String,
    pub year: u32,
}

#[derive(Debug, Serialize, Type)]
pub struct MusicTags {
    pub title: String,
    pub artist: String,
    pub album: AlbumTags,
}

#[derive(Debug, Serialize, Type)]
pub struct FileTags {
    pub path: String,
    pub duration: f64,
    pub bit_depth: u8,
    pub sample_rate: u32,
}

#[derive(Debug, Serialize, Clone)]
struct TrackChangeEvent {
    path: String,
}

#[derive(Debug, Serialize, Type)]
pub struct TrackMetadata {
    pub file: Vec<FileTags>,
    pub tags: Vec<MusicTags>,
    pub cover: Option<String>,
}

enum PlayerCommand {
    Play,
    Pause,
    Seek(f64),
    Position(Sender<f64>),
    Append(Vec<String>),
}

struct PlayerHandle {
    tx: Sender<PlayerCommand>,
}

impl PlayerHandle {
    fn new(app: AppHandle) -> Result<Self, String> {
        let (tx, rx) = channel::<PlayerCommand>();

        thread::spawn(move || {
            let stream_handle = match OutputStreamBuilder::open_default_stream() {
                Ok(s) => s,
                Err(e) => {
                    eprintln!("Failed to open audio stream: {}", e);
                    return;
                }
            };

            let sink = Sink::connect_new(&stream_handle.mixer());

            while let Ok(cmd) = rx.recv() {
                match cmd {
                    PlayerCommand::Play => sink.play(),
                    PlayerCommand::Pause => sink.pause(),
                    PlayerCommand::Position(reply_tx) => {
                        let _ = reply_tx.send(sink.get_pos().as_secs_f64());
                    }
                    PlayerCommand::Seek(seek_time) => {
                        let duration = Duration::from_secs_f64(seek_time);
                        if let Err(e) = sink.try_seek(duration) {
                            eprintln!("Seek failed: {}", e);
                        }
                    }
                    PlayerCommand::Append(paths) => {
                        for p in paths {
                            let path = Path::new(&p);
                            if !path.exists() {
                                eprintln!("Audio file not found: {}", path.display());
                                continue;
                            }

                            let file = match File::open(path) {
                                Ok(f) => f,
                                Err(e) => {
                                    eprintln!("Failed to open {}: {}", path.display(), e);
                                    continue;
                                }
                            };

                            let decoder = match Decoder::try_from(file) {
                                Ok(d) => d,
                                Err(e) => {
                                    eprintln!("Failed to decode {}: {}", path.display(), e);
                                    continue;
                                }
                            };

                            let app_clone = app.clone();
                            let track_path = p.clone();
                            let cb = EmptyCallback::new(Box::new(move || {
                                let _ = app_clone
                                    .emit(
                                        "track-change",
                                        TrackChangeEvent {
                                            path: track_path.clone(),
                                        },
                                    )
                                    .unwrap();
                                println!("track changed: {}", track_path);
                            }));
                            sink.append(cb);

                            sink.append(decoder);
                        }
                    }
                }
            }

            drop(stream_handle);
        });

        Ok(Self { tx })
    }

    fn play(&self) -> Result<(), String> {
        self.tx
            .send(PlayerCommand::Play)
            .map_err(|e| format!("Failed to send play command: {}", e))
    }

    fn pause(&self) -> Result<(), String> {
        self.tx
            .send(PlayerCommand::Pause)
            .map_err(|e| format!("Failed to send pause command: {}", e))
    }

    fn seek(&self, seek_time: f64) -> Result<(), String> {
        self.tx
            .send(PlayerCommand::Seek(seek_time))
            .map_err(|e| format!("Failed to send seek command: {}", e))
    }

    fn position(&self) -> Result<f64, String> {
        let (tx, rx) = channel::<f64>();
        self.tx
            .send(PlayerCommand::Position(tx))
            .map_err(|e| format!("Failed to send position command: {}", e))?;
        rx.recv()
            .map_err(|e| format!("Failed to receive position: {}", e))
    }

    fn append(&self, paths: Vec<String>) -> Result<(), String> {
        self.tx
            .send(PlayerCommand::Append(paths))
            .map_err(|e| format!("Failed to send append command: {}", e))
    }
}

type PlayerState = Arc<Mutex<Option<PlayerHandle>>>;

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
        return Err("Failed to initialize player".into());
    }
}

#[command]
#[specta]
fn pause(player_state: State<'_, PlayerState>) -> Result<String, String> {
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
fn seek(player_state: State<'_, PlayerState>, seek_time: f64) -> Result<String, String> {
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
fn position(player_state: State<'_, PlayerState>) -> Result<f64, String> {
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
fn append(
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
async fn metadata(path: String, cover: Option<bool>) -> Result<TrackMetadata, String> {
    let want_cover = cover.unwrap_or(false);
    match Probe::open(&path).and_then(|p| p.read()) {
        Ok(tagged) => {
            let properties = tagged.properties();
            let tags_vec: Vec<MusicTags> = tagged
                .tags()
                .last()
                .map(|t| {
                    let name = t
                        .get_string(&ItemKey::AlbumTitle)
                        .unwrap_or_default()
                        .to_string();

                    let artist = t
                        .get_string(&ItemKey::AlbumArtist)
                        .unwrap_or_else(|| "Unknown Artist")
                        .to_string();

                    let year = t
                        .get_string(&ItemKey::RecordingDate)
                        .unwrap_or_default()
                        .parse::<u32>()
                        .unwrap_or_default();

                    MusicTags {
                        title: t
                            .get_string(&ItemKey::TrackTitle)
                            .unwrap_or_default()
                            .to_string(),

                        artist: t
                            .get_string(&ItemKey::TrackArtist)
                            .unwrap_or_default()
                            .to_string(),

                        album: AlbumTags {
                            name: name,
                            artist: artist,
                            year: year,
                        },
                    }
                })
                .into_iter()
                .collect();

            let file_vec = vec![FileTags {
                path: path.clone(),
                duration: properties.duration().as_secs_f64(),
                sample_rate: properties.sample_rate().unwrap_or_default(),
                bit_depth: properties.bit_depth().unwrap_or_default(),
            }];

            let cover_base64 = if want_cover {
                tagged
                    .tags()
                    .iter()
                    .find_map(|t| t.pictures().first())
                    .map(|p| base64::engine::general_purpose::STANDARD.encode(p.data()))
            } else {
                None
            };

            Ok(TrackMetadata {
                tags: tags_vec,
                file: file_vec,
                cover: cover_base64,
            })
        }
        Err(e) => Err(format!("failed to read {}: {}", path, e)),
    }
}

#[command]
#[specta]
async fn read(paths: Vec<String>) -> Result<Vec<TrackMetadata>, String> {
    let mut out = Vec::with_capacity(paths.len());
    for p in paths {
        match metadata(p, Some(false)).await {
            Ok(m) => out.push(m),
            Err(e) => return Err(e),
        }
    }
    Ok(out)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[cfg(debug_assertions)]
    let builder = Builder::<tauri::Wry>::new().commands(collect_commands![
        read, play, pause, metadata, seek, position, append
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
            read, play, pause, metadata, seek, position, append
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
