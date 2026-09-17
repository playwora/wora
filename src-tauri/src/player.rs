// @hiaaryan: The audio thread, the queue, and the OS media controls.

use crate::discord::{DiscordPresence, Presence};
use rodio::{
    source::SeekError, ChannelCount, Decoder, DeviceSinkBuilder, Float, Player, Sample, SampleRate,
    Source,
};
use serde::Serialize;
use souvlaki::{
    MediaControlEvent, MediaControls, MediaMetadata, MediaPlayback, MediaPosition, PlatformConfig,
};
use specta::Type;
use std::{
    fs::File,
    sync::{
        atomic::{AtomicBool, AtomicUsize, Ordering},
        mpsc::{channel, Sender},
        Arc, Mutex,
    },
    thread,
    time::Duration,
};
use tauri::{AppHandle, Emitter};

use crate::library::read_metadata;

// @hiaaryan: What is queued and where playback sits in it; the UI resolves paths itself.
#[derive(Debug, Serialize, Type, Clone)]
pub(crate) struct QueueSnapshot {
    pub paths: Vec<String>,
    pub index: u32,
}

#[derive(Debug, Serialize, Clone)]
struct TrackChangeEvent {
    path: String,
}

// @hiaaryan: Lets the UI follow a pause that started at the OS controls, not the button.
#[derive(Debug, Serialize, Clone)]
struct PlaybackEvent {
    playing: bool,
    position: f64,
}

// @hiaaryan: Fires on the first sample. Wraps the decoder; `EmptyCallback` would resample every boundary.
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

// @hiaaryan: Maps a normalized level onto the linear factor via rodio's `amplify_normalized` curve.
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

// @hiaaryan: Past this into a track, "previous" restarts it rather than stepping back.
const RESTART_WINDOW: Duration = Duration::from_secs(3);

// @hiaaryan: Appends `path` tagged with its queue position; rodio's queue exposes no cursor.
fn enqueue(
    player: &Player,
    media_tx: &Sender<MediaUpdate>,
    playing: &Arc<AtomicUsize>,
    index: usize,
    path: &str,
) {
    // @hiaaryan: `try_from` sets byte length, marks it seekable, and keeps gapless trimming.
    let decoder = match File::open(path)
        .map_err(|e| e.to_string())
        .and_then(|file| Decoder::try_from(file).map_err(|e| e.to_string()))
    {
        Ok(decoder) => decoder,
        Err(e) => {
            eprintln!("Failed to enqueue {}: {}", path, e);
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

// @hiaaryan: What the presentation thread needs to keep the UI and the OS media controls in step.
enum MediaUpdate {
    Track(String),
    Playback { playing: bool, position: Duration },
}

// @hiaaryan: A percent-encoded `file://` URL; the app data directory contains a space.
fn file_url(path: &str) -> Option<String> {
    url::Url::from_file_path(path)
        .ok()
        .map(|url| url.to_string())
}

// @hiaaryan: Windows needs a window handle to hang the transport controls off.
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
    Replace(Vec<String>),
    Queue(Sender<QueueSnapshot>),
    Next,
    Previous,
}

pub(crate) struct PlayerHandle {
    tx: Sender<PlayerCommand>,
}

impl PlayerHandle {
    pub(crate) fn new(app: AppHandle) -> Result<Self, String> {
        let (tx, rx) = channel::<PlayerCommand>();
        let (ready_tx, ready_rx) = channel::<Result<(), String>>();
        let (media_tx, media_rx) = channel::<MediaUpdate>();
        let is_playing = Arc::new(AtomicBool::new(false));

        // @hiaaryan: Emitting crosses the IPC boundary, which must not happen on the audio thread.
        let commands = tx.clone();
        let controls_playing = is_playing.clone();
        // @hiaaryan: `None` unless an application id is configured; every send then no-ops.
        let discord = DiscordPresence::new();

        thread::spawn(move || {
            let mut controls = MediaControls::new(PlatformConfig {
                display_name: "Wora",
                dbus_name: "wora",
                hwnd: media_window_handle(&app),
            })
            .map_err(|e| eprintln!("OS media controls unavailable: {:?}", e))
            .ok();

            if let Some(controls) = controls.as_mut() {
                // @hiaaryan: OS intents go down the same command channel as the transport buttons.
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
                            // @hiaaryan: The reply is dropped; the OS has nowhere to show an error.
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
                        if let Err(e) =
                            app.emit("track-change", TrackChangeEvent { path: path.clone() })
                        {
                            eprintln!("Failed to emit track-change: {}", e);
                        }

                        // @hiaaryan: A second tag read, off the audio thread and warm by now.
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

                        if let (Some(discord), Some(tags)) = (discord.as_ref(), tags) {
                            discord.send(Presence::Track {
                                title: tags.title.clone(),
                                artist: tags.artist.clone(),
                                album: tags.album.name.clone(),
                                album_artist: tags.album.artist.clone(),
                                duration,
                            });
                        }

                        let Some(controls) = controls.as_mut() else {
                            continue;
                        };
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
                        if let Err(e) = app.emit(
                            "playback-change",
                            PlaybackEvent {
                                playing,
                                position: position.as_secs_f64(),
                            },
                        ) {
                            eprintln!("Failed to emit playback-change: {}", e);
                        }

                        if let Some(discord) = discord.as_ref() {
                            discord.send(Presence::Playback { playing, position });
                        }

                        let Some(controls) = controls.as_mut() else {
                            continue;
                        };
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

            // @hiaaryan: rodio consumes played sources, so stepping back rebuilds from paths.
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
                    PlayerCommand::Queue(reply_tx) => {
                        let _ = reply_tx.send(QueueSnapshot {
                            paths: queue.clone(),
                            index: playing.load(Ordering::Relaxed) as u32,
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
                    // @hiaaryan: Selecting a track drops whatever was queued, as Spotify and Music do.
                    PlayerCommand::Replace(paths) => {
                        // @hiaaryan: `stop` not `clear`: appending drains a stopped queue but races a clear.
                        player.stop();
                        queue.clear();
                        playing.store(0, Ordering::Relaxed);

                        // @hiaaryan: Play the first track now; queueing the album first delayed it by every probe.
                        let mut rest = paths.into_iter();
                        let Some(first) = rest.next() else { continue };

                        enqueue(&player, &media_tx, &playing, 0, &first);
                        queue.push(first);

                        player.play();
                        is_playing.store(true, Ordering::Relaxed);
                        let _ = media_tx.send(MediaUpdate::Playback {
                            playing: true,
                            position: Duration::ZERO,
                        });

                        // @hiaaryan: Well before the first track ends, so the boundary stays gapless.
                        for path in rest {
                            enqueue(&player, &media_tx, &playing, queue.len(), &path);
                            queue.push(path);
                        }
                    }
                    // @hiaaryan: Leaves the rest of the queue intact, so the next boundary stays gapless.
                    PlayerCommand::Next => player.skip_one(),
                    PlayerCommand::Previous => {
                        let index = playing.load(Ordering::Relaxed);
                        let restart = player.get_pos() >= RESTART_WINDOW || index == 0;

                        if restart {
                            if let Err(e) = player.try_seek(Duration::ZERO) {
                                eprintln!("Restart failed: {}", e);
                            }
                        } else {
                            // @hiaaryan: `stop` not `clear`: `append` drains a stopped queue but races a pending clear.
                            player.stop();
                            for (offset, path) in queue.iter().enumerate().skip(index - 1) {
                                enqueue(&player, &media_tx, &playing, offset, path);
                            }
                            player.play();
                        }
                    }
                }
            }
        });

        // @hiaaryan: Surface a device failure on the triggering command, not as a dead handle.
        ready_rx
            .recv()
            .map_err(|_| "Audio thread stopped before it was ready".to_string())??;

        Ok(Self { tx })
    }

    // @hiaaryan: Fire and forget; the only failure is the audio thread being gone.
    fn send(&self, command: PlayerCommand) -> Result<(), String> {
        self.tx
            .send(command)
            .map_err(|_| "Audio thread stopped".to_string())
    }

    // @hiaaryan: Sends a command carrying a reply channel and waits on the answer.
    fn request<T>(&self, command: impl FnOnce(Sender<T>) -> PlayerCommand) -> Result<T, String> {
        let (reply_tx, reply_rx) = channel();
        self.send(command(reply_tx))?;
        reply_rx
            .recv()
            .map_err(|_| "Audio thread stopped".to_string())
    }

    pub(crate) fn play(&self) -> Result<(), String> {
        self.send(PlayerCommand::Play)
    }

    pub(crate) fn pause(&self) -> Result<(), String> {
        self.send(PlayerCommand::Pause)
    }

    pub(crate) fn next(&self) -> Result<(), String> {
        self.send(PlayerCommand::Next)
    }

    pub(crate) fn previous(&self) -> Result<(), String> {
        self.send(PlayerCommand::Previous)
    }

    pub(crate) fn volume(&self, level: f64) -> Result<(), String> {
        self.send(PlayerCommand::Volume(level))
    }

    pub(crate) fn append(&self, paths: Vec<String>) -> Result<(), String> {
        self.send(PlayerCommand::Append(paths))
    }

    pub(crate) fn replace(&self, paths: Vec<String>) -> Result<(), String> {
        self.send(PlayerCommand::Replace(paths))
    }

    pub(crate) fn seek(&self, seek_time: f64) -> Result<(), String> {
        self.request(|reply| PlayerCommand::Seek(seek_time, reply))?
    }

    pub(crate) fn position(&self) -> Result<f64, String> {
        self.request(PlayerCommand::Position)
    }

    pub(crate) fn queue(&self) -> Result<QueueSnapshot, String> {
        self.request(PlayerCommand::Queue)
    }
}

pub(crate) type PlayerState = Mutex<Option<PlayerHandle>>;
