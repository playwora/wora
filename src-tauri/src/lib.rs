use image::{codecs::jpeg::JpegEncoder, imageops::FilterType};
use lofty::{
    file::{AudioFile, FileType, TaggedFileExt},
    picture::Picture,
    prelude::ItemKey,
    probe::Probe,
};
use rodio::{
    source::SeekError, ChannelCount, Decoder, DeviceSinkBuilder, Float, Player, Sample, SampleRate,
    Source,
};
use serde::Serialize;
use specta::specta;
use specta::Type;
#[cfg(debug_assertions)]
use specta_typescript::Typescript;
use std::{
    collections::hash_map::DefaultHasher,
    fs::{self, File},
    hash::{Hash, Hasher},
    sync::{
        atomic::{AtomicUsize, Ordering},
        mpsc::{channel, Sender},
        Arc, Mutex,
    },
    thread,
    time::Duration,
};
use tauri::{command, AppHandle, Emitter, Manager, State};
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
    pub lossless: bool,
}

/// Whether a container holds losslessly encoded audio.
///
/// This is a property of the codec, not of the bit depth or sample rate — a
/// 16-bit/44.1 kHz FLAC is lossless, and a 48 kHz MP3 is not. MP4 is the only
/// ambiguous case, since the container carries either ALAC or AAC; ALAC reports
/// a bit depth and AAC does not, so that stands in for the codec.
fn is_lossless(file_type: FileType, bit_depth: Option<u8>) -> bool {
    match file_type {
        FileType::Flac | FileType::Wav | FileType::Aiff | FileType::Ape | FileType::WavPack => true,
        FileType::Mp4 => bit_depth.is_some(),
        _ => false,
    }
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

/// Wraps a source and fires a callback the moment it yields its first sample.
///
/// `rodio::source::EmptyCallback` does the same job as a separate queue entry,
/// but it reports a placeholder 1 channel / 48 kHz. When a source ends, the
/// queue advertises the *next* entry's channel count and sample rate so the
/// mixer can set up its resampler (see `SourcesQueueOutput::channels`), so an
/// interleaved callback entry makes the mixer reconfigure to mono 48 kHz and
/// straight back at every track boundary. Wrapping the decoder keeps one queue
/// entry per track and forwards the real stream metadata, so tracks run into
/// each other seamlessly.
struct NotifyOnStart<S> {
    inner: S,
    on_start: Option<Box<dyn FnOnce() + Send>>,
}

impl<S> NotifyOnStart<S> {
    fn new(inner: S, on_start: impl FnOnce() + Send + 'static) -> Self {
        Self {
            inner,
            on_start: Some(Box::new(on_start)),
        }
    }
}

impl<S: Source> Iterator for NotifyOnStart<S> {
    type Item = Sample;

    #[inline]
    fn next(&mut self) -> Option<Self::Item> {
        let sample = self.inner.next()?;
        if let Some(on_start) = self.on_start.take() {
            on_start();
        }
        Some(sample)
    }

    #[inline]
    fn size_hint(&self) -> (usize, Option<usize>) {
        self.inner.size_hint()
    }
}

impl<S: Source> Source for NotifyOnStart<S> {
    #[inline]
    fn current_span_len(&self) -> Option<usize> {
        self.inner.current_span_len()
    }

    #[inline]
    fn channels(&self) -> ChannelCount {
        self.inner.channels()
    }

    #[inline]
    fn sample_rate(&self) -> SampleRate {
        self.inner.sample_rate()
    }

    #[inline]
    fn total_duration(&self) -> Option<Duration> {
        self.inner.total_duration()
    }

    #[inline]
    fn try_seek(&mut self, pos: Duration) -> Result<(), SeekError> {
        self.inner.try_seek(pos)
    }
}

/// Maps a normalized `0.0..=1.0` level onto the linear amplitude factor that
/// `Player::set_volume` expects.
///
/// `set_volume` is a raw per-sample multiplier, so driving it straight from a
/// slider would spend most of the travel in a range that barely changes
/// perceived loudness. This is the curve rodio uses for
/// `Source::amplify_normalized`, which it recommends for exactly this case.
fn normalized_volume(level: f64) -> Float {
    const GROWTH_RATE: Float = 6.907_755_4;
    const SCALE_FACTOR: Float = 1000.0;

    let level = (level as Float).clamp(0.0, 1.0);
    let mut amplitude = Float::exp(GROWTH_RATE * level) / SCALE_FACTOR;
    if level < 0.1 {
        amplitude *= level * 10.0;
    }
    amplitude
}

/// Anything past this into a track means "previous" restarts it rather than
/// stepping back, which is how every other player behaves.
const RESTART_WINDOW: Duration = Duration::from_secs(3);

/// Decodes `path` and appends it, tagged with its position in the queue.
///
/// The callback fires when the track produces its first sample, which is the
/// only moment the audio thread can know which entry is actually playing —
/// rodio's queue does not expose a cursor.
fn enqueue(
    player: &Player,
    notify_tx: &Sender<String>,
    playing: &Arc<AtomicUsize>,
    index: usize,
    path: &str,
) {
    let file = match File::open(path) {
        Ok(f) => f,
        Err(e) => {
            eprintln!("Failed to open {}: {}", path, e);
            return;
        }
    };

    // `TryFrom<File>` is the decoder rodio recommends for files: it sets the
    // byte length and marks the stream seekable for fast seeks, and leaves
    // gapless trimming of encoder delay and padding on.
    let decoder = match Decoder::try_from(file) {
        Ok(d) => d,
        Err(e) => {
            eprintln!("Failed to decode {}: {}", path, e);
            return;
        }
    };

    let notify_tx = notify_tx.clone();
    let playing = playing.clone();
    let announced = path.to_owned();
    player.append(NotifyOnStart::new(decoder, move || {
        playing.store(index, Ordering::Relaxed);
        let _ = notify_tx.send(announced);
    }));
}

enum PlayerCommand {
    Play,
    Pause,
    Seek(f64, Sender<Result<(), String>>),
    Position(Sender<f64>),
    Volume(f64),
    Append(Vec<String>),
    Next,
    Previous,
}

struct PlayerHandle {
    tx: Sender<PlayerCommand>,
}

impl PlayerHandle {
    fn new(app: AppHandle) -> Result<Self, String> {
        let (tx, rx) = channel::<PlayerCommand>();
        let (ready_tx, ready_rx) = channel::<Result<(), String>>();
        let (notify_tx, notify_rx) = channel::<String>();

        // Emitting a Tauri event serialises a payload and crosses the IPC
        // boundary. That must not happen on the audio thread, where any stall
        // is an audible dropout, so track changes are handed over a channel and
        // emitted from here instead.
        thread::spawn(move || {
            while let Ok(path) = notify_rx.recv() {
                if let Err(e) = app.emit("track-change", TrackChangeEvent { path }) {
                    eprintln!("Failed to emit track-change: {}", e);
                }
            }
        });

        thread::spawn(move || {
            let device_sink = match DeviceSinkBuilder::open_default_sink() {
                Ok(device_sink) => {
                    let _ = ready_tx.send(Ok(()));
                    device_sink
                }
                Err(e) => {
                    let _ = ready_tx.send(Err(format!("Failed to open audio output: {}", e)));
                    return;
                }
            };

            let player = Player::connect_new(device_sink.mixer());

            // Everything appended so far, in order, plus which entry is
            // sounding. rodio consumes a source once it has played, so stepping
            // backwards means rebuilding the queue from the paths.
            let mut queue: Vec<String> = Vec::new();
            let playing = Arc::new(AtomicUsize::new(0));

            while let Ok(cmd) = rx.recv() {
                match cmd {
                    PlayerCommand::Play => player.play(),
                    PlayerCommand::Pause => player.pause(),
                    PlayerCommand::Position(reply_tx) => {
                        let _ = reply_tx.send(player.get_pos().as_secs_f64());
                    }
                    PlayerCommand::Volume(level) => player.set_volume(normalized_volume(level)),
                    PlayerCommand::Seek(seek_time, reply_tx) => {
                        let duration = Duration::from_secs_f64(seek_time);
                        let _ = reply_tx.send(
                            player
                                .try_seek(duration)
                                .map_err(|e| format!("Seek failed: {}", e)),
                        );
                    }
                    PlayerCommand::Append(paths) => {
                        for p in paths {
                            enqueue(&player, &notify_tx, &playing, queue.len(), &p);
                            queue.push(p);
                        }
                    }
                    // `skip_one` leaves the rest of the queue intact, so the
                    // track after the skipped one still runs into its successor
                    // gaplessly.
                    PlayerCommand::Next => player.skip_one(),
                    PlayerCommand::Previous => {
                        let index = playing.load(Ordering::Relaxed);
                        let restart = player.get_pos() >= RESTART_WINDOW || index == 0;

                        if restart {
                            if let Err(e) = player.try_seek(Duration::ZERO) {
                                eprintln!("Restart failed: {}", e);
                            }
                        } else {
                            // The previous track is already consumed, so drop
                            // what is queued and rebuild from there. `stop`
                            // rather than `clear`: `append` knows how to wait
                            // for a stopped queue to drain before resuming,
                            // whereas appending over a pending clear races it.
                            player.stop();
                            for (offset, path) in
                                queue.iter().enumerate().skip(index - 1)
                            {
                                enqueue(&player, &notify_tx, &playing, offset, path);
                            }
                            player.play();
                        }
                    }
                }
            }
        });

        // Wait for the device to open so a failure surfaces as an error on the
        // command that triggered it, instead of leaving a handle whose audio
        // thread is already gone.
        ready_rx
            .recv()
            .map_err(|_| "Audio thread stopped before it was ready".to_string())??;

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
        let (tx, rx) = channel::<Result<(), String>>();
        self.tx
            .send(PlayerCommand::Seek(seek_time, tx))
            .map_err(|e| format!("Failed to send seek command: {}", e))?;
        rx.recv()
            .map_err(|e| format!("Failed to receive seek result: {}", e))?
    }

    fn position(&self) -> Result<f64, String> {
        let (tx, rx) = channel::<f64>();
        self.tx
            .send(PlayerCommand::Position(tx))
            .map_err(|e| format!("Failed to send position command: {}", e))?;
        rx.recv()
            .map_err(|e| format!("Failed to receive position: {}", e))
    }

    fn volume(&self, level: f64) -> Result<(), String> {
        self.tx
            .send(PlayerCommand::Volume(level))
            .map_err(|e| format!("Failed to send volume command: {}", e))
    }

    fn next(&self) -> Result<(), String> {
        self.tx
            .send(PlayerCommand::Next)
            .map_err(|e| format!("Failed to send next command: {}", e))
    }

    fn previous(&self) -> Result<(), String> {
        self.tx
            .send(PlayerCommand::Previous)
            .map_err(|e| format!("Failed to send previous command: {}", e))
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
    // `Duration::from_secs_f64` panics on negative and non-finite values, and
    // this number comes straight from the frontend.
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

    // Volume can be set before anything is queued, so bring the player up the
    // same way `play` and `append` do rather than dropping the setting.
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

/// Longest edge of a cached cover, in pixels.
///
/// The grid draws covers at 224 CSS px, which is 448 device px on a 2x display,
/// and the now-playing card never exceeds 88. 512 covers both with headroom.
const COVER_MAX_EDGE: u32 = 512;

/// JPEG quality for cached covers. High enough to be indistinguishable at the
/// sizes above, low enough that the whole cache is a few megabytes.
const COVER_QUALITY: u8 = 82;

/// Writes an album's embedded cover art to `<app data dir>/albums`, downscaled,
/// and returns the absolute path.
///
/// Embedded art is mastered for print, not for a grid: covers in a real library
/// run to 3000x3000, which the browser decodes to ~36 MB of bitmap each to paint
/// a 224 px tile. Downscaling on the way in is what keeps the grid cheap to
/// scroll; the originals stay in the audio files, so this directory is a
/// derived cache that can be rebuilt at any size by rescanning.
///
/// The output is always JPEG so the cache path is known before decoding — an
/// album's second track can return the hit without touching the pixels.
fn cache_cover(app: &AppHandle, album: &AlbumTags, picture: &Picture) -> Option<String> {
    // Keyed on the album identity the database is already unique on, so a
    // rescan overwrites in place rather than orphaning the previous file. The
    // size is in the name so changing it invalidates the cache by itself.
    let mut hasher = DefaultHasher::new();
    album.name.hash(&mut hasher);
    album.artist.hash(&mut hasher);

    let directory = app
        .path()
        .app_data_dir()
        .map_err(|e| eprintln!("Failed to resolve app data dir: {}", e))
        .ok()?
        .join("albums");
    let file = directory.join(format!(
        "{:016x}-{}.jpg",
        hasher.finish(),
        COVER_MAX_EDGE
    ));

    if file.exists() {
        return Some(file.to_string_lossy().into_owned());
    }

    let decoded = image::load_from_memory(picture.data())
        .map_err(|e| eprintln!("Failed to decode cover for {}: {}", album.name, e))
        .ok()?;

    // `resize` fits inside the box and keeps the aspect ratio, so non-square art
    // is letterboxed by the layout rather than squashed here.
    let resized = if decoded.width() > COVER_MAX_EDGE || decoded.height() > COVER_MAX_EDGE {
        decoded.resize(COVER_MAX_EDGE, COVER_MAX_EDGE, FilterType::Lanczos3)
    } else {
        decoded
    };

    let mut encoded = Vec::new();
    if let Err(e) = JpegEncoder::new_with_quality(&mut encoded, COVER_QUALITY)
        .encode_image(&resized.to_rgb8())
    {
        eprintln!("Failed to encode cover for {}: {}", album.name, e);
        return None;
    }

    if let Err(e) = fs::create_dir_all(&directory) {
        eprintln!("Failed to create {}: {}", directory.display(), e);
        return None;
    }

    // Scans run several threads at once and an album's tracks all resolve to
    // this same path, so write aside and rename: the swap is atomic, and the
    // loser of a race just replaces an identical file.
    let staged = file.with_extension(format!("jpg.{:?}", thread::current().id()));
    if let Err(e) = fs::write(&staged, &encoded) {
        eprintln!("Failed to write cover {}: {}", staged.display(), e);
        return None;
    }
    if let Err(e) = fs::rename(&staged, &file) {
        eprintln!("Failed to place cover {}: {}", file.display(), e);
        let _ = fs::remove_file(&staged);
        return None;
    }

    Some(file.to_string_lossy().into_owned())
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

fn read_metadata(app: &AppHandle, path: String, want_cover: bool) -> Result<TrackMetadata, String> {
    match Probe::open(&path).and_then(|p| p.read()) {
        Ok(tagged) => {
            let properties = tagged.properties();
            let tags_vec: Vec<MusicTags> = tagged
                .tags()
                .last()
                .map(|t| {
                    let name = t
                        .get_string(ItemKey::AlbumTitle)
                        .unwrap_or_default()
                        .to_string();

                    let artist = t
                        .get_string(ItemKey::AlbumArtist)
                        .unwrap_or("Unknown Artist")
                        .to_string();

                    let year = t
                        .get_string(ItemKey::RecordingDate)
                        .unwrap_or_default()
                        .parse::<u32>()
                        .unwrap_or_default();

                    MusicTags {
                        title: t
                            .get_string(ItemKey::TrackTitle)
                            .unwrap_or_default()
                            .to_string(),

                        artist: t
                            .get_string(ItemKey::TrackArtist)
                            .unwrap_or_default()
                            .to_string(),

                        album: AlbumTags {
                            name,
                            artist,
                            year,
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
                lossless: is_lossless(tagged.file_type(), properties.bit_depth()),
            }];

            let cover = if want_cover {
                tagged
                    .tags()
                    .iter()
                    .find_map(|t| t.pictures().first())
                    .zip(tags_vec.first())
                    .and_then(|(picture, tags)| cache_cover(app, &tags.album, picture))
            } else {
                None
            };

            Ok(TrackMetadata {
                tags: tags_vec,
                file: file_vec,
                cover,
            })
        }
        Err(e) => Err(format!("failed to read {}: {}", path, e)),
    }
}

#[command]
#[specta]
async fn read(app: AppHandle, paths: Vec<String>) -> Result<Vec<TrackMetadata>, String> {
    // Reading tags is bound by the disk, not the CPU: on a cold external drive a
    // single file costs ~150ms, almost all of it waiting on I/O. Reading one at a
    // time leaves the device idle between requests, so fan out and keep several
    // reads in flight.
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
