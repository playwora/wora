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
use souvlaki::{
    MediaControlEvent, MediaControls, MediaMetadata, MediaPlayback, MediaPosition, PlatformConfig,
};
use specta::specta;
use specta::Type;
#[cfg(debug_assertions)]
use specta_typescript::Typescript;
use std::{
    collections::hash_map::DefaultHasher,
    fs,
    io::Cursor,
    hash::{Hash, Hasher},
    sync::{
        atomic::{AtomicBool, AtomicUsize, Ordering},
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
    pub track: u32,
    pub disc: u32,
}

#[derive(Debug, Serialize, Type)]
pub struct FileTags {
    pub path: String,
    pub duration: f64,
    pub bit_depth: u8,
    pub sample_rate: u32,
    pub lossless: bool,
    pub hi_res: bool,
}

/// Reads a positional tag, which is sometimes written "5/12"; 0 means untagged.
fn tag_number(tag: &lofty::tag::Tag, key: ItemKey) -> u32 {
    tag.get_string(key)
        .and_then(|value| value.split('/').next())
        .and_then(|value| value.trim().parse().ok())
        .unwrap_or_default()
}

/// Whether the samples exceed CD quality; orthogonal to [`is_lossless`].
fn is_hi_res(bit_depth: Option<u8>, sample_rate: Option<u32>) -> bool {
    bit_depth.is_some_and(|depth| depth > 16) || sample_rate.is_some_and(|rate| rate > 44100)
}

/// Whether the codec is lossless. MP4 is ambiguous, so bit depth stands in: ALAC reports one, AAC does not.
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

/// Fires on a source's first sample. Wraps the decoder rather than using `EmptyCallback`, whose placeholder 1ch/48kHz would make the mixer resample at every track boundary.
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

/// Maps a normalized level onto the linear factor `set_volume` wants, using rodio's own `amplify_normalized` curve.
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

/// Past this into a track, "previous" restarts it rather than stepping back.
const RESTART_WINDOW: Duration = Duration::from_secs(3);

/// Appends `path` tagged with its queue position; rodio's queue exposes no cursor.
fn enqueue(
    player: &Player,
    media_tx: &Sender<MediaUpdate>,
    playing: &Arc<AtomicUsize>,
    index: usize,
    path: &str,
) {
    // Read whole, decode from memory: rodio pulls the decoder from inside the
    // audio callback, so a read that reaches the disk there is a dropout.
    let bytes = match fs::read(path) {
        Ok(bytes) => bytes,
        Err(e) => {
            eprintln!("Failed to read {}: {}", path, e);
            return;
        }
    };

    // Via the builder, not `try_from`: that leaves the stream marked unseekable.
    let length = bytes.len() as u64;
    let decoder = match Decoder::builder()
        .with_data(Cursor::new(bytes))
        .with_byte_len(length)
        .with_seekable(true)
        .build()
    {
        Ok(d) => d,
        Err(e) => {
            eprintln!("Failed to decode {}: {}", path, e);
            return;
        }
    };

    let media_tx = media_tx.clone();
    let playing = playing.clone();
    let announced = path.to_owned();
    player.append(NotifyOnStart::new(decoder, move || {
        playing.store(index, Ordering::Relaxed);
        let _ = media_tx.send(MediaUpdate::Track(announced));
    }));
}

/// What the presentation thread needs to keep the UI and the OS media controls in step.
enum MediaUpdate {
    Track(String),
    Playback { playing: bool, position: Duration },
}

/// A percent-encoded `file://` URL; the app data directory contains a space.
fn file_url(path: &str) -> Option<String> {
    url::Url::from_file_path(path)
        .ok()
        .map(|url| url.to_string())
}

/// Windows needs a window handle to hang the transport controls off.
fn media_window_handle(app: &AppHandle) -> Option<*mut std::ffi::c_void> {
    #[cfg(target_os = "windows")]
    {
        app.get_webview_window("main")
            .and_then(|window| window.hwnd().ok())
            .map(|handle| handle.0 as *mut std::ffi::c_void)
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = app;
        None
    }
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
        let (media_tx, media_rx) = channel::<MediaUpdate>();
        let is_playing = Arc::new(AtomicBool::new(false));

        // Emitting crosses the IPC boundary, which must not happen on the audio thread.
        let commands = tx.clone();
        let controls_playing = is_playing.clone();

        thread::spawn(move || {
            let mut controls = MediaControls::new(PlatformConfig {
                display_name: "Wora",
                dbus_name: "wora",
                hwnd: media_window_handle(&app),
            })
            .map_err(|e| eprintln!("OS media controls unavailable: {:?}", e))
            .ok();

            if let Some(controls) = controls.as_mut() {
                // OS intents go down the same command channel as the transport buttons.
                let result = controls.attach(move |event| {
                    let command = match event {
                        MediaControlEvent::Play => Some(PlayerCommand::Play),
                        MediaControlEvent::Pause | MediaControlEvent::Stop => {
                            Some(PlayerCommand::Pause)
                        }
                        MediaControlEvent::Toggle => {
                            Some(if controls_playing.load(Ordering::Relaxed) {
                                PlayerCommand::Pause
                            } else {
                                PlayerCommand::Play
                            })
                        }
                        MediaControlEvent::Next => Some(PlayerCommand::Next),
                        MediaControlEvent::Previous => Some(PlayerCommand::Previous),
                        MediaControlEvent::SetPosition(MediaPosition(position)) => {
                            // The reply is dropped; the OS has nowhere to show an error.
                            let (reply, _) = channel();
                            Some(PlayerCommand::Seek(position.as_secs_f64(), reply))
                        }
                        _ => None,
                    };

                    if let Some(command) = command {
                        let _ = commands.send(command);
                    }
                });

                if let Err(e) = result {
                    eprintln!("Failed to attach media controls: {:?}", e);
                }
            }

            while let Ok(update) = media_rx.recv() {
                match update {
                    MediaUpdate::Track(path) => {
                        if let Err(e) = app.emit(
                            "track-change",
                            TrackChangeEvent { path: path.clone() },
                        ) {
                            eprintln!("Failed to emit track-change: {}", e);
                        }

                        let Some(controls) = controls.as_mut() else { continue };
                        // A second tag read, off the audio thread and warm by now.
                        let Ok(metadata) = read_metadata(&app, path, true) else {
                            continue;
                        };

                        let tags = metadata.tags.first();
                        let cover = metadata.cover.as_deref().and_then(file_url);
                        let duration = metadata
                            .file
                            .first()
                            .map(|file| file.duration)
                            .filter(|seconds| seconds.is_finite() && *seconds >= 0.0)
                            .map(Duration::from_secs_f64);

                        let result = controls.set_metadata(MediaMetadata {
                            title: tags.map(|tags| tags.title.as_str()),
                            artist: tags.map(|tags| tags.artist.as_str()),
                            album: tags.map(|tags| tags.album.name.as_str()),
                            cover_url: cover.as_deref(),
                            duration,
                        });

                        if let Err(e) = result {
                            eprintln!("Failed to set now playing metadata: {:?}", e);
                        }
                    }
                    MediaUpdate::Playback { playing, position } => {
                        let Some(controls) = controls.as_mut() else { continue };
                        let progress = Some(MediaPosition(position));
                        let result = controls.set_playback(if playing {
                            MediaPlayback::Playing { progress }
                        } else {
                            MediaPlayback::Paused { progress }
                        });

                        if let Err(e) = result {
                            eprintln!("Failed to set playback status: {:?}", e);
                        }
                    }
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

            // rodio consumes played sources, so stepping back means rebuilding from paths.
            let mut queue: Vec<String> = Vec::new();
            let playing = Arc::new(AtomicUsize::new(0));

            while let Ok(cmd) = rx.recv() {
                match cmd {
                    PlayerCommand::Play => {
                        player.play();
                        is_playing.store(true, Ordering::Relaxed);
                        let _ = media_tx.send(MediaUpdate::Playback {
                            playing: true,
                            position: player.get_pos(),
                        });
                    }
                    PlayerCommand::Pause => {
                        player.pause();
                        is_playing.store(false, Ordering::Relaxed);
                        let _ = media_tx.send(MediaUpdate::Playback {
                            playing: false,
                            position: player.get_pos(),
                        });
                    }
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
                            enqueue(&player, &media_tx, &playing, queue.len(), &p);
                            queue.push(p);
                        }
                    }
                    // Leaves the rest of the queue intact, so the next boundary stays gapless.
                    PlayerCommand::Next => player.skip_one(),
                    PlayerCommand::Previous => {
                        let index = playing.load(Ordering::Relaxed);
                        let restart = player.get_pos() >= RESTART_WINDOW || index == 0;

                        if restart {
                            if let Err(e) = player.try_seek(Duration::ZERO) {
                                eprintln!("Restart failed: {}", e);
                            }
                        } else {
                            // `stop` not `clear`: `append` drains a stopped queue, but races a pending clear.
                            player.stop();
                            for (offset, path) in
                                queue.iter().enumerate().skip(index - 1)
                            {
                                enqueue(&player, &media_tx, &playing, offset, path);
                            }
                            player.play();
                        }
                    }
                }
            }
        });

        // Surface a device failure on the triggering command, not as a dead handle.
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

/// Longest edge of a cached cover; the grid draws 224 CSS px, 448 on a 2x display.
const COVER_MAX_EDGE: u32 = 512;

/// JPEG quality for cached covers: indistinguishable at that size, a few MB in total.
const COVER_QUALITY: u8 = 82;

/// Writes an album's cover to `<app data>/albums`, downscaled. Always JPEG so the cache path is known before decoding.
fn cache_cover(app: &AppHandle, album: &AlbumTags, picture: &Picture) -> Option<String> {
    // Keyed on the album identity the database is unique on; size in the name self-invalidates.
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

    // Fits inside the box and keeps the aspect ratio rather than squashing.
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

    // Threads race on this path, so write aside and rename: the swap is atomic.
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
                        track: tag_number(t, ItemKey::TrackNumber),
                        disc: tag_number(t, ItemKey::DiscNumber),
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
                // Only meaningful alongside `lossless`: lossy files report high rates too.
                hi_res: is_lossless(tagged.file_type(), properties.bit_depth())
                    && is_hi_res(properties.bit_depth(), properties.sample_rate()),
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
