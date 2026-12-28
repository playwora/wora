// @hiaaryan: The audio thread, the queue, and the OS media controls.

use crate::discord::{DiscordPresence, Presence};
use crate::hog::Hog;
use crate::library::read_metadata;
use crate::logged;
use rodio::{
    cpal::{
        self,
        traits::{DeviceTrait, HostTrait},
        BufferSize, DeviceId, SupportedBufferSize,
    },
    source::{EmptyCallback, SeekError},
    ChannelCount, Decoder, Device, DeviceSinkBuilder, Float, MixerDeviceSink, Player, Sample,
    SampleRate, Source,
};
use serde::Serialize;
use souvlaki::{
    MediaControlEvent, MediaControls, MediaMetadata, MediaPlayback, MediaPosition, PlatformConfig,
};
use specta::Type;
use std::{
    cell::RefCell,
    f64::consts::{SQRT_2, TAU},
    fs::File,
    sync::{
        atomic::{AtomicU32, AtomicU64, AtomicUsize, Ordering},
        mpsc::{channel, Receiver, Sender},
        Arc, Mutex,
    },
    thread,
    time::Duration,
};
use tauri::{AppHandle, Emitter};

// @hiaaryan: What is queued and where playback sits in it; the UI resolves paths itself.
#[derive(Serialize, Type)]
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

// @hiaaryan: How much sound is kept for the UI to draw, in frames of a left and a right sample.
const SCOPE_FRAMES: usize = 32768;

// @hiaaryan: How many frames one reading of the scope carries. `SIZE` in `lib/spectrum.ts`.
const SCOPE_WINDOW: usize = 4096;

// @hiaaryan: The sound most lately handed to the output, and the rate it is at. The audio
// thread only stores into it and never waits; a reader may catch one frame half written.
struct Scope {
    samples: [AtomicU32; 2 * SCOPE_FRAMES],
    frames: AtomicUsize,
    rate: AtomicU32,
}

static SCOPE: Scope = Scope {
    samples: [const { AtomicU32::new(0) }; 2 * SCOPE_FRAMES],
    frames: AtomicUsize::new(0),
    rate: AtomicU32::new(0),
};

// @hiaaryan: The frames up to `end`, as raw bytes: the rate, the frames played and the end
// used as `f64`s, then each frame's left and right as `f32`s, oldest first.
pub(crate) fn scope(end: f64) -> Vec<u8> {
    let played = SCOPE.frames.load(Ordering::Relaxed);
    let rate = SCOPE.rate.load(Ordering::Relaxed);

    // @hiaaryan: Sound arrives a buffer at a time, so the reader trails what was played
    // and walks up to it evenly. A tenth of a second back is as far as it may fall.
    let slack = (rate as usize / 10).min(SCOPE_FRAMES - SCOPE_WINDOW);
    let end = (end as usize).clamp(played.saturating_sub(slack), played);

    let first = 2 * (end + SCOPE_FRAMES - SCOPE_WINDOW);
    let samples = (0..2 * SCOPE_WINDOW)
        .map(|index| SCOPE.samples[(first + index) % (2 * SCOPE_FRAMES)].load(Ordering::Relaxed));

    [f64::from(rate), played as f64, end as f64]
        .into_iter()
        .flat_map(f64::to_le_bytes)
        .chain(samples.flat_map(u32::to_le_bytes))
        .collect()
}

// @hiaaryan: Where the equaliser's bands sit, an octave apart, in hertz.
const BANDS: [f64; 10] = [
    31.25, 62.5, 125.0, 250.0, 500.0, 1000.0, 2000.0, 4000.0, 8000.0, 16000.0,
];

// @hiaaryan: Each band's gain in decibels, as the bits of an `f64`, and how often they were
// set: the audio thread works its filters out again only when that count moves.
static GAINS: [AtomicU64; BANDS.len()] = [const { AtomicU64::new(0) }; BANDS.len()];
static TUNINGS: AtomicUsize = AtomicUsize::new(0);

pub(crate) fn equalize(gains: &[f64]) {
    for (band, gain) in GAINS.iter().zip(gains) {
        band.store(gain.to_bits(), Ordering::Relaxed);
    }
    TUNINGS.fetch_add(1, Ordering::Release);
}

// @hiaaryan: A peaking filter an octave wide, from the Audio EQ Cookbook: `b0 b1 b2 a1 a2`.
fn peak(frequency: f64, gain: f64, rate: f64) -> [f64; 5] {
    // @hiaaryan: A band the rate cannot carry passes everything as it is.
    if 2.0 * frequency >= rate {
        return [1.0, 0.0, 0.0, 0.0, 0.0];
    }

    let turn = TAU * frequency / rate;
    let amount = 10f64.powf(gain / 40.0);
    let alpha = turn.sin() / (2.0 * SQRT_2);
    let (middle, scale) = (-2.0 * turn.cos(), 1.0 + alpha / amount);

    [
        (1.0 + alpha * amount) / scale,
        middle / scale,
        (1.0 - alpha * amount) / scale,
        middle / scale,
        (1.0 - alpha / amount) / scale,
    ]
}

// @hiaaryan: How many times over a filter raises the power of a tone at `frequency`.
fn power([b0, b1, b2, a1, a2]: [f64; 5], frequency: f64, rate: f64) -> f64 {
    let turn = TAU * frequency / rate;
    let (once, twice) = (turn.cos(), (2.0 * turn).cos());

    (b0 * b0 + b1 * b1 + b2 * b2 + 2.0 * (b0 * b1 + b1 * b2) * once + 2.0 * b0 * b2 * twice)
        / (1.0 + a1 * a1 + a2 * a2 + 2.0 * (a1 + a1 * a2) * once + 2.0 * a2 * twice)
}

// @hiaaryan: One band's filter, and what it remembers of each channel. FLAC carries eight at most.
#[derive(Clone, Copy)]
struct Band {
    weights: [f64; 5],
    memory: [[f64; 2]; 8],
}

struct Equalizer {
    tunings: usize,
    rate: u32,
    // @hiaaryan: What keeps the loudest boost under full scale. `None` with every band at
    // zero, when samples pass untouched.
    headroom: Option<f64>,
    bands: [Band; BANDS.len()],
}

// @hiaaryan: The audio thread's own, not each track's: sound running on across a gapless
// boundary would click if the next track's filters started from silence.
thread_local! {
    static EQUALIZER: RefCell<Equalizer> = const {
        RefCell::new(Equalizer {
            tunings: 0,
            rate: 0,
            headroom: None,
            bands: [Band { weights: [0.0; 5], memory: [[0.0; 2]; 8] }; BANDS.len()],
        })
    };
}

impl Equalizer {
    fn tune(&mut self, rate: f64) {
        let gains = GAINS
            .each_ref()
            .map(|gain| f64::from_bits(gain.load(Ordering::Relaxed)));

        for ((band, frequency), gain) in self.bands.iter_mut().zip(BANDS).zip(gains) {
            band.weights = peak(frequency, gain, rate);
        }

        // @hiaaryan: Boosts beside each other add up, so the loudest pitch is looked for at
        // each band and half-way to the next, not read off the highest gain.
        let loudest = BANDS
            .iter()
            .flat_map(|frequency| [*frequency, frequency * SQRT_2])
            .map(|frequency| {
                let raised = |band: &Band| power(band.weights, frequency, rate);
                self.bands.iter().map(raised).product::<f64>()
            })
            .fold(1.0, f64::max);

        self.headroom = gains
            .iter()
            .any(|gain| *gain != 0.0)
            .then(|| loudest.sqrt().recip());
    }

    #[inline]
    fn run(&mut self, channel: u16, sample: Sample, rate: u32) -> Sample {
        let tunings = TUNINGS.load(Ordering::Acquire);
        if (tunings, rate) != (self.tunings, self.rate) {
            (self.tunings, self.rate) = (tunings, rate);
            self.tune(f64::from(rate));
        }

        let Some(headroom) = self.headroom else {
            return sample;
        };

        // @hiaaryan: In `f64`: at high rates the low bands sit too close to 1 for an `f32`.
        let mut value = f64::from(sample) * headroom;
        for band in &mut self.bands {
            let [b0, b1, b2, a1, a2] = band.weights;
            let [first, second] = &mut band.memory[usize::from(channel) % 8];

            let out = b0 * value + *first;
            *first = b1 * value - a1 * out + *second;
            *second = b2 * value - a2 * out;
            value = out;
        }

        value as Sample
    }
}

// @hiaaryan: Wraps the decoder, as `EmptyCallback` would resample every boundary. It says when
// the track starts, equalises what passes through and copies that to the scope.
struct Tap<S> {
    inner: S,
    on_start: Option<Box<dyn FnOnce() + Send>>,
    // @hiaaryan: The frame being put together, and which of its channels comes next.
    frame: [Sample; 2],
    channel: u16,
}

impl<S> Tap<S> {
    fn new(inner: S, on_start: impl FnOnce() + Send + 'static) -> Self {
        Self {
            inner,
            on_start: Some(Box::new(on_start)),
            frame: [0.0; 2],
            channel: 0,
        }
    }
}

impl<S: Source> Iterator for Tap<S> {
    type Item = Sample;

    #[inline]
    fn next(&mut self) -> Option<Self::Item> {
        let sample = self.inner.next()?;
        if let Some(on_start) = self.on_start.take() {
            on_start();
        }

        let (channels, rate) = (self.inner.channels().get(), self.inner.sample_rate().get());
        let sample =
            EQUALIZER.with_borrow_mut(|equalizer| equalizer.run(self.channel, sample, rate));

        // @hiaaryan: Mono fills both sides, and channels past the second are left out.
        match self.channel {
            0 => self.frame = [sample; 2],
            1 => self.frame[1] = sample,
            _ => {}
        }
        self.channel += 1;

        if self.channel >= channels {
            self.channel = 0;

            let at = 2 * (SCOPE.frames.fetch_add(1, Ordering::Relaxed) % SCOPE_FRAMES);
            SCOPE.samples[at].store(self.frame[0].to_bits(), Ordering::Relaxed);
            SCOPE.samples[at + 1].store(self.frame[1].to_bits(), Ordering::Relaxed);
            SCOPE.rate.store(rate, Ordering::Relaxed);
        }

        Some(sample)
    }

    #[inline]
    fn size_hint(&self) -> (usize, Option<usize>) {
        self.inner.size_hint()
    }
}

impl<S: Source> Source for Tap<S> {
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
    // @hiaaryan: Which device plays, and whether it is taken for wora alone and run at each
    // track's own rate.
    Output {
        device: Option<String>,
        exclusive: bool,
    },
    // @hiaaryan: Everything queued at the current rate has been handed to the device. Carries
    // the batch it was queued in, so one that outlives its batch is not acted on.
    Drained(usize),
}

// @hiaaryan: A device the sound can go to, by the id cpal will find it by again.
#[derive(Serialize, Type)]
pub(crate) struct Output {
    id: String,
    name: String,
}

pub(crate) fn outputs() -> Vec<Output> {
    cpal::default_host()
        .output_devices()
        .into_iter()
        .flatten()
        .filter_map(|device| {
            Some(Output {
                id: device.id().ok()?.to_string(),
                name: device.description().ok()?.name().to_owned(),
            })
        })
        .collect()
}

// @hiaaryan: The device at `rate`, in the widest format it takes there, so nothing between
// the file and the device has to resample or narrow it. `None` when it has no such rate.
fn tuned(device: &Device, rate: SampleRate) -> Option<MixerDeviceSink> {
    let channels = device.default_output_config().ok()?.channels();
    let config = device
        .supported_output_configs()
        .ok()?
        .filter(|range| range.channels() == channels)
        .filter_map(|range| range.try_with_sample_rate(rate.get()))
        .max_by_key(|config| config.sample_format().bits_per_sample())?;

    let mut builder = DeviceSinkBuilder::from_device(device.clone())
        .ok()?
        .with_supported_config(&config);

    // @hiaaryan: The same 50ms rodio asks for by default. Counted in frames it is a fixed size,
    // which at four times the rate would be a quarter of the time.
    if let SupportedBufferSize::Range { min, max } = *config.buffer_size() {
        builder = builder.with_buffer_size(BufferSize::Fixed((rate.get() / 20).clamp(min, max)));
    }

    logged(
        builder.open_stream(),
        format_args!("open the output at {rate} Hz"),
    )
}

// @hiaaryan: Everything the audio thread owns.
struct Deck {
    // @hiaaryan: `None` between closing one output and opening the next, or when none opens.
    sink: Option<MixerDeviceSink>,
    player: Player,
    // @hiaaryan: rodio consumes played sources, so stepping back rebuilds from these paths.
    queue: Vec<String>,
    // @hiaaryan: The first of them rodio has not been handed yet.
    next: usize,
    // @hiaaryan: The queue position sounding now; rodio's own queue exposes no cursor.
    playing: Arc<AtomicUsize>,
    media_tx: Sender<MediaUpdate>,
    commands: Sender<PlayerCommand>,
    volume: f64,
    // @hiaaryan: `None` is whichever device the system is using.
    device: Option<DeviceId>,
    exclusive: bool,
    claim: Option<Hog>,
    // @hiaaryan: The rate every track handed to rodio shares; `None` when the output is left
    // as the system has it and rodio resamples to that.
    rate: Option<SampleRate>,
    // @hiaaryan: Counts the times the output fell silent. Nothing is sounding while `idle`,
    // which is the only time the output may be closed.
    batch: usize,
    idle: bool,
    // @hiaaryan: The track a change of output picks up again mid-way. The UI is already
    // showing it, and announcing it again would send its clock back to zero.
    resumed: Option<usize>,
}

impl Deck {
    // @hiaaryan: Closes the output and opens it again, at `rate` when the device can run there.
    fn open(&mut self, rate: Option<SampleRate>) {
        let paused = self.player.is_paused();

        // @hiaaryan: Closed first. A raw hardware device opens once, and macOS reports a rate
        // change to a stream that is still open as that stream failing.
        self.sink = None;

        let host = cpal::default_host();

        // @hiaaryan: Exclusive mode settles on the system's device when it first opens: once taken,
        // the default moves elsewhere, and cpal's default-following unit is refused by a taken one.
        if self.exclusive && self.device.is_none() {
            self.device = host
                .default_output_device()
                .and_then(|device| device.id().ok());
        }

        // @hiaaryan: `None` when no device was settled on, or the one that was has gone;
        // either way the sound goes wherever the system is sending it.
        let device = self.device.as_ref().and_then(|id| host.device_by_id(id));

        if self.exclusive && self.claim.is_none() {
            self.claim = device.as_ref().and_then(Hog::take);
        }

        self.sink = rate
            .zip(device.as_ref())
            .and_then(|(rate, device)| tuned(device, rate))
            .or_else(|| {
                let shared = match device {
                    Some(device) => DeviceSinkBuilder::from_device(device)
                        .and_then(|builder| builder.open_sink_or_fallback()),
                    None => DeviceSinkBuilder::open_default_sink(),
                };
                logged(shared, "open the audio output")
            });
        self.rate = rate;

        // @hiaaryan: rodio prints a warning each time an output is closed, and closing it is
        // how the rate is changed.
        if let Some(sink) = &mut self.sink {
            sink.log_on_drop(false);
        }

        // @hiaaryan: With no output there is still a player, so every command has one to act on.
        self.player = self
            .sink
            .as_ref()
            .map_or_else(|| Player::new().0, |sink| Player::connect_new(sink.mixer()));
        if paused {
            self.player.pause();
        }
        self.level();
    }

    // @hiaaryan: Exactly 1 in exclusive mode: any other factor rewrites every sample, and the
    // curve's own top lands a hair off it.
    fn level(&self) {
        self.player.set_volume(if self.exclusive {
            1.0
        } else {
            normalized_volume(self.volume)
        });
    }

    // @hiaaryan: Hands rodio every queued track that plays without the output changing, each tagged
    // to report when it starts. One at another rate waits for those to play out, then reopens.
    fn fill(&mut self) {
        while let Some(path) = self.queue.get(self.next).cloned() {
            // @hiaaryan: `try_from` sets byte length, marks it seekable, and keeps gapless trimming.
            let Some(decoder) = logged(File::open(&path), format_args!("open {path}"))
                .and_then(|file| logged(Decoder::try_from(file), format_args!("decode {path}")))
            else {
                self.next += 1;
                continue;
            };

            let rate = self.exclusive.then(|| decoder.sample_rate());

            if self.sink.is_none() || rate != self.rate {
                if !self.idle && self.sink.is_some() {
                    let (commands, batch) = (self.commands.clone(), self.batch);
                    self.player.append(EmptyCallback::new(Box::new(move || {
                        let _ = commands.send(PlayerCommand::Drained(batch));
                    })));
                    return;
                }

                self.open(rate);
            }

            let (media_tx, playing, index) =
                (self.media_tx.clone(), self.playing.clone(), self.next);
            let announced = self.resumed.take() != Some(index);
            self.player.append(Tap::new(decoder, move || {
                playing.store(index, Ordering::Relaxed);
                if announced {
                    let _ = media_tx.send(MediaUpdate::Track(path));
                }
            }));

            self.idle = false;
            self.next += 1;
        }
    }

    // @hiaaryan: A track held back for its rate is waiting on the ones before it, and the
    // rest of the queue on that track; filling again would only queue a second wait.
    fn push(&mut self, paths: impl IntoIterator<Item = String>) {
        let held = self.next < self.queue.len();
        self.queue.extend(paths);

        if !held {
            self.fill();
        }
    }

    // @hiaaryan: Drops what rodio holds and hands it the queue again from `from`.
    fn restart(&mut self, from: usize) {
        // @hiaaryan: `stop` not `clear`: appending drains a stopped queue but races a clear.
        self.player.stop();
        self.batch += 1;
        self.idle = true;
        self.next = from;
        self.fill();
    }

    // @hiaaryan: rodio waits for the audio callback to carry a seek out. With no output there
    // is no callback, and the wait would never end.
    fn seek(&self, position: Duration) -> Result<(), String> {
        if self.sink.is_none() {
            return Err("No audio output".into());
        }

        self.player
            .try_seek(position)
            .map_err(|e| format!("Seek failed: {e}"))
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
            PlayerCommand::Volume(level) => {
                self.volume = level;
                self.level();
            }
            PlayerCommand::Seek(position, reply) => {
                let _ = reply.send(self.seek(position));
            }
            PlayerCommand::Append(paths) => self.push(paths),
            // @hiaaryan: Selecting a track drops whatever was queued, as Spotify and Music do.
            PlayerCommand::Replace(paths) => {
                self.queue.clear();
                self.playing.store(0, Ordering::Relaxed);

                // @hiaaryan: Play the first track now; queueing the album first delayed it by every probe.
                let mut paths = paths.into_iter();
                self.queue.extend(paths.next());
                self.restart(0);

                if !self.queue.is_empty() {
                    self.set_playing(true, Duration::ZERO);
                    // @hiaaryan: Well before the first track ends, so the boundary stays gapless.
                    self.push(paths);
                }
            }
            // @hiaaryan: Leaves the rest of the queue intact, so the next boundary stays gapless.
            PlayerCommand::Next => self.player.skip_one(),
            PlayerCommand::Previous => {
                let index = self.playing.load(Ordering::Relaxed);

                if index == 0 || self.player.get_pos() >= RESTART_WINDOW {
                    logged(self.seek(Duration::ZERO), "restart the track");
                } else {
                    self.restart(index - 1);
                    self.player.play();
                }
            }
            PlayerCommand::Output { device, exclusive } => {
                let (index, position) =
                    (self.playing.load(Ordering::Relaxed), self.player.get_pos());
                let sounding = !self.player.empty();

                self.device = device.and_then(|id| id.parse().ok());
                self.exclusive = exclusive;
                // @hiaaryan: Let go of, so the next output is opened from nothing: the device
                // may be another one, and the claim on the old one goes with it.
                (self.sink, self.claim) = (None, None);

                // @hiaaryan: With nothing loaded there is nothing to carry over, and the
                // next track opens the output for itself.
                if sounding {
                    self.resumed = Some(index);
                    self.restart(index);
                    logged(self.seek(position), "return to the position");
                }
            }
            PlayerCommand::Drained(batch) if batch == self.batch => {
                // @hiaaryan: The last samples were handed over, not yet heard: one buffer is
                // still being played and one is waiting behind it. Closing now would cut them.
                if let Some(config) = self.sink.as_ref().map(MixerDeviceSink::config) {
                    if let BufferSize::Fixed(frames) = *config.buffer_size() {
                        let buffer = f64::from(frames) / f64::from(config.sample_rate().get());
                        thread::sleep(Duration::from_secs_f64(2.0 * buffer));
                    }
                }

                self.batch += 1;
                self.idle = true;
                self.fill();
            }
            PlayerCommand::Drained(_) => {}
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

                if let Some(tags) = metadata.tags {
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

                discord.send(Presence::Playback { playing, position });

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

        let drained = tx.clone();
        thread::spawn(move || {
            let mut deck = Deck {
                sink: None,
                player: Player::new().0,
                queue: Vec::new(),
                next: 0,
                playing: Arc::default(),
                media_tx,
                commands: drained,
                volume: 1.0,
                device: None,
                exclusive: false,
                claim: None,
                rate: None,
                batch: 0,
                idle: true,
                resumed: None,
            };

            deck.open(None);
            let opened = deck.sink.is_some();
            let _ = ready_tx.send(opened.then_some(()).ok_or("Failed to open audio output"));
            if !opened {
                return;
            }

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

#[cfg(test)]
mod tests {
    use super::*;

    // @hiaaryan: The loudest a full-scale tone at `frequency` comes out, once it has settled.
    fn heard(frequency: f64) -> Sample {
        let tone = |index: u32| (TAU * frequency * f64::from(index) / 48000.0).sin() as Sample;
        let run =
            |index| EQUALIZER.with_borrow_mut(|equalizer| equalizer.run(0, tone(index), 48000));

        (0..96000).map(run).skip(48000).fold(0.0, Sample::max)
    }

    #[test]
    fn boosts_stay_under_full_scale_and_flat_is_untouched() {
        equalize(&[12.0; 10]);
        assert!((heard(1000.0) - 1.0).abs() < 0.01 && heard(1414.0) < 1.01);

        equalize(&[0.0; 10]);
        assert_eq!(heard(1000.0).to_bits(), 1f32.to_bits());
    }
}
