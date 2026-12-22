// @hiaaryan: The audio thread, the queue, and the OS media controls.

use crate::discord::{DiscordPresence, Presence};
use crate::library::read_metadata;
use crate::logged;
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
        atomic::{AtomicUsize, Ordering},
        mpsc::{channel, Receiver, Sender},
        Arc, Mutex,
    },
    thread,
    time::Duration,
};
use tauri::{AppHandle, Emitter};

// @hiaaryan: What is queued and where playback sits in it; the UI resolves paths itself.
#[derive(Debug, Serialize, Type, Clone)]
pub(crate) struct QueueSnapshot {
    pub paths: Vec<String>,
    pub index: u32,
}

#[derive(Serialize, Clone)]
struct TrackChangeEvent<'a> {
    path: &'a str,
}

// @hiaaryan: Lets the UI follow a pause that started at the OS controls, not the button.
#[derive(Serialize, Clone)]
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

// @hiaaryan: What the presentation thread needs to keep the UI and the OS media controls in step.
enum MediaUpdate {
    Track(String),
    Playback { playing: bool, position: Duration },
}

pub(crate) enum PlayerCommand {
    Play,
    Pause,
    // @hiaaryan: The OS play/pause key; only the audio thread knows which way it goes.
    Toggle,
    Seek(Duration, Sender<Result<(), String>>),
    Position(Sender<f64>),
    Volume(f64),
    Append(Vec<String>),
    Replace(Vec<String>),
    Queue(Sender<QueueSnapshot>),
    Next,
    Previous,
}

// @hiaaryan: Everything the audio thread owns.
struct Deck {
    player: Player,
    // @hiaaryan: rodio consumes played sources, so stepping back rebuilds from these paths.
    queue: Vec<String>,
    // @hiaaryan: The queue position sounding now; rodio's own queue exposes no cursor.
    playing: Arc<AtomicUsize>,
    media_tx: Sender<MediaUpdate>,
}

impl Deck {
    // @hiaaryan: Hands `queue[index]` to rodio, tagged so its first sample reports the position.
    fn enqueue(&self, index: usize) {
        let path = &self.queue[index];

        // @hiaaryan: `try_from` sets byte length, marks it seekable, and keeps gapless trimming.
        let Some(decoder) = logged(File::open(path), format_args!("open {path}"))
            .and_then(|file| logged(Decoder::try_from(file), format_args!("decode {path}")))
        else {
            return;
        };

        let (media_tx, playing, announced) =
            (self.media_tx.clone(), self.playing.clone(), path.clone());
        self.player.append(NotifyOnStart::new(decoder, move || {
            playing.store(index, Ordering::Relaxed);
            let _ = media_tx.send(MediaUpdate::Track(announced));
        }));
    }

    fn push(&mut self, paths: impl IntoIterator<Item = String>) {
        for path in paths {
            self.queue.push(path);
            self.enqueue(self.queue.len() - 1);
        }
    }

    fn set_playing(&self, playing: bool, position: Duration) {
        if playing {
            self.player.play();
        } else {
            self.player.pause();
        }

        let _ = self
            .media_tx
            .send(MediaUpdate::Playback { playing, position });
    }

    fn handle(&mut self, command: PlayerCommand) {
        match command {
            PlayerCommand::Play => self.set_playing(true, self.player.get_pos()),
            PlayerCommand::Pause => self.set_playing(false, self.player.get_pos()),
            PlayerCommand::Toggle => {
                self.set_playing(self.player.is_paused(), self.player.get_pos());
            }
            PlayerCommand::Queue(reply) => {
                let _ = reply.send(QueueSnapshot {
                    paths: self.queue.clone(),
                    index: self.playing.load(Ordering::Relaxed) as u32,
                });
            }
            PlayerCommand::Position(reply) => {
                let _ = reply.send(self.player.get_pos().as_secs_f64());
            }
            PlayerCommand::Volume(level) => self.player.set_volume(normalized_volume(level)),
            PlayerCommand::Seek(position, reply) => {
                let _ = reply.send(
                    self.player
                        .try_seek(position)
                        .map_err(|e| format!("Seek failed: {e}")),
                );
            }
            PlayerCommand::Append(paths) => self.push(paths),
            // @hiaaryan: Selecting a track drops whatever was queued, as Spotify and Music do.
            PlayerCommand::Replace(paths) => {
                // @hiaaryan: `stop` not `clear`: appending drains a stopped queue but races a clear.
                self.player.stop();
                self.queue.clear();
                self.playing.store(0, Ordering::Relaxed);

                // @hiaaryan: Play the first track now; queueing the album first delayed it by every probe.
                let mut paths = paths.into_iter();
                let Some(first) = paths.next() else { return };
                self.push([first]);
                self.set_playing(true, Duration::ZERO);

                // @hiaaryan: Well before the first track ends, so the boundary stays gapless.
                self.push(paths);
            }
            // @hiaaryan: Leaves the rest of the queue intact, so the next boundary stays gapless.
            PlayerCommand::Next => self.player.skip_one(),
            PlayerCommand::Previous => {
                let index = self.playing.load(Ordering::Relaxed);

                if index == 0 || self.player.get_pos() >= RESTART_WINDOW {
                    logged(self.player.try_seek(Duration::ZERO), "restart the track");
                } else {
                    // @hiaaryan: `stop` not `clear`, for the same reason as `Replace`.
                    self.player.stop();
                    for index in index - 1..self.queue.len() {
                        self.enqueue(index);
                    }
                    self.player.play();
                }
            }
        }
    }
}

// @hiaaryan: A percent-encoded `file://` URL; the app data directory contains a space.
fn file_url(path: &str) -> Option<String> {
    url::Url::from_file_path(path).ok().map(String::from)
}

// @hiaaryan: Windows needs a window handle to hang the transport controls off.
fn media_window_handle(app: &AppHandle) -> Option<*mut std::ffi::c_void> {
    #[cfg(target_os = "windows")]
    {
        tauri::Manager::get_webview_window(app, "main")
            .and_then(|window| window.hwnd().ok())
            .map(|handle| handle.0 as *mut std::ffi::c_void)
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = app;
        None
    }
}

// @hiaaryan: The presentation thread: keeps the UI, the OS media controls and Discord in step.
// Emitting crosses the IPC boundary, which must not happen on the audio thread.
fn present(app: &AppHandle, commands: Sender<PlayerCommand>, updates: Receiver<MediaUpdate>) {
    // @hiaaryan: `None` unless an application id is configured.
    let discord = DiscordPresence::new();
    let mut controls = logged(
        MediaControls::new(PlatformConfig {
            display_name: "Wora",
            dbus_name: "wora",
            hwnd: media_window_handle(app),
        }),
        "reach the OS media controls",
    );

    if let Some(controls) = controls.as_mut() {
        // @hiaaryan: OS intents go down the same command channel as the transport buttons.
        let attached = controls.attach(move |event| {
            let command = match event {
                MediaControlEvent::Play => PlayerCommand::Play,
                MediaControlEvent::Pause | MediaControlEvent::Stop => PlayerCommand::Pause,
                MediaControlEvent::Toggle => PlayerCommand::Toggle,
                MediaControlEvent::Next => PlayerCommand::Next,
                MediaControlEvent::Previous => PlayerCommand::Previous,
                // @hiaaryan: The reply is dropped; the OS has nowhere to show an error.
                MediaControlEvent::SetPosition(MediaPosition(position)) => {
                    PlayerCommand::Seek(position, channel().0)
                }
                _ => return,
            };

            let _ = commands.send(command);
        });

        logged(attached, "attach the media controls");
    }

    for update in updates {
        match update {
            MediaUpdate::Track(path) => {
                logged(
                    app.emit("track-change", TrackChangeEvent { path: &path }),
                    "emit track-change",
                );

                // @hiaaryan: A second tag read, off the audio thread and warm by now.
                let Ok(metadata) = read_metadata(app, &path) else {
                    continue;
                };

                let tags = metadata.tags.as_ref();
                let cover = metadata.cover.as_deref().and_then(file_url);
                let duration = Duration::try_from_secs_f64(metadata.file.duration).ok();

                if let Some(controls) = controls.as_mut() {
                    logged(
                        controls.set_metadata(MediaMetadata {
                            title: tags.map(|tags| tags.title.as_str()),
                            artist: tags.map(|tags| tags.artist.as_str()),
                            album: tags.map(|tags| tags.album.name.as_str()),
                            cover_url: cover.as_deref(),
                            duration,
                        }),
                        "set the now playing metadata",
                    );
                }

                if let (Some(discord), Some(tags)) = (&discord, metadata.tags) {
                    discord.send(Presence::Track {
                        title: tags.title,
                        artist: tags.artist,
                        album: tags.album.name,
                        album_artist: tags.album.artist,
                        duration,
                    });
                }
            }
            MediaUpdate::Playback { playing, position } => {
                let event = PlaybackEvent {
                    playing,
                    position: position.as_secs_f64(),
                };
                logged(app.emit("playback-change", event), "emit playback-change");

                if let Some(discord) = &discord {
                    discord.send(Presence::Playback { playing, position });
                }

                if let Some(controls) = controls.as_mut() {
                    let progress = Some(MediaPosition(position));
                    let playback = if playing {
                        MediaPlayback::Playing { progress }
                    } else {
                        MediaPlayback::Paused { progress }
                    };
                    logged(controls.set_playback(playback), "set the playback status");
                }
            }
        }
    }
}

pub(crate) struct PlayerHandle {
    tx: Sender<PlayerCommand>,
}

impl PlayerHandle {
    pub(crate) fn new(app: AppHandle) -> Result<Self, String> {
        let (tx, rx) = channel();
        let (ready_tx, ready_rx) = channel();
        let (media_tx, media_rx) = channel();

        let commands = tx.clone();
        thread::spawn(move || present(&app, commands, media_rx));

        thread::spawn(move || {
            let opened = DeviceSinkBuilder::open_default_sink()
                .map_err(|e| format!("Failed to open audio output: {e}"));
            let _ = ready_tx.send(opened.as_ref().map(|_| ()).map_err(String::clone));
            let Ok(device_sink) = opened else { return };

            let mut deck = Deck {
                player: Player::connect_new(device_sink.mixer()),
                queue: Vec::new(),
                playing: Arc::default(),
                media_tx,
            };

            for command in rx {
                deck.handle(command);
            }
        });

        // @hiaaryan: Surface a device failure on the triggering command, not as a dead handle.
        ready_rx
            .recv()
            .map_err(|_| "Audio thread stopped before it was ready")??;

        Ok(Self { tx })
    }

    // @hiaaryan: Fire and forget; the only failure is the audio thread being gone.
    pub(crate) fn send(&self, command: PlayerCommand) -> Result<(), String> {
        self.tx
            .send(command)
            .map_err(|_| "Audio thread stopped".into())
    }

    // @hiaaryan: Sends a command carrying a reply channel and waits on the answer.
    pub(crate) fn request<T>(
        &self,
        command: impl FnOnce(Sender<T>) -> PlayerCommand,
    ) -> Result<T, String> {
        let (reply_tx, reply_rx) = channel();
        self.send(command(reply_tx))?;
        reply_rx.recv().map_err(|_| "Audio thread stopped".into())
    }
}

pub(crate) type PlayerState = Mutex<Option<PlayerHandle>>;
