// @hiaaryan: Hears each file through once, for how loud it is and how well it was made.

use crate::{
    library::{is_lossless, walk},
    logged,
};
use ebur128::{EbuR128, Mode};
use lofty::{
    config::ParseOptions,
    file::{AudioFile, TaggedFileExt},
    probe::Probe,
};
use rodio::{Decoder, Source};
use serde::{Deserialize, Serialize};
use specta::Type;
use std::{
    collections::{BTreeMap, HashSet},
    f32::consts::TAU,
    fs::{self, File},
    path::PathBuf,
    sync::{
        atomic::{AtomicBool, Ordering},
        Mutex,
    },
};
use tauri::{AppHandle, Emitter, Manager};

// @hiaaryan: What one hearing of a file found. All zero for one that could not be decoded.
#[derive(Clone, Default, Serialize, Deserialize, Type)]
pub struct Analysis {
    // @hiaaryan: When the file last changed, as the walk reports it: heard again if that moves.
    pub stamp: f64,
    // @hiaaryan: In LUFS, and the largest sample, where 1 is full scale.
    pub loudness: f32,
    pub peak: f32,
    // @hiaaryan: The "DR" figure: how far the peaks stand above the loud parts, in decibels.
    pub range: f32,
    // @hiaaryan: Runs of three or more frames held at full scale.
    pub clipped: u32,
    // @hiaaryan: The hertz where the treble falls off a cliff, or 0 where it never does.
    pub cutoff: u32,
    pub rate: u32,
    pub lossless: bool,
    // @hiaaryan: More than 16 bits on paper, with every sample a 16-bit one.
    pub padded: bool,
}

static STORE: Mutex<BTreeMap<String, Analysis>> = Mutex::new(BTreeMap::new());
static BUSY: AtomicBool = AtomicBool::new(false);

// @hiaaryan: The level ReplayGain 2 brings every track to, in LUFS.
const REFERENCE: f32 = -18.0;

// @hiaaryan: The scope's own reading and its own rule for a cut, `lib/spectrum.ts` and
// `visuals.tsx`: frames in a reading, the level that counts as none, and how steep a cliff is.
const SIZE: usize = 4096;
const FLOOR: f32 = -90.0;
const CLIFF: f32 = 0.15;

// @hiaaryan: What sits at or over this is at full scale: the top of 16 bits is a hair under 1.
const FULL: f32 = 0.9999;

pub(crate) fn all() -> Vec<(String, Analysis)> {
    let all = |(path, heard): (&String, &Analysis)| (path.clone(), heard.clone());
    STORE
        .lock()
        .map(|store| store.iter().map(all).collect())
        .unwrap_or_default()
}

pub(crate) fn of(path: &str) -> Option<Analysis> {
    STORE.lock().ok()?.get(path).cloned()
}

// @hiaaryan: What brings a measured track to the reference level, stopped where it would clip.
pub(crate) fn level(path: &str) -> Option<f32> {
    let heard = of(path).filter(|heard| heard.peak > 0.0)?;
    Some(
        10f32
            .powf((REFERENCE - heard.loudness) / 20.0)
            .min(heard.peak.recip()),
    )
}

fn file(app: &AppHandle) -> Option<PathBuf> {
    Some(logged(app.path().app_data_dir(), "resolve the app data dir")?.join("analysis.json"))
}

// @hiaaryan: A file from an older build that no longer reads is the same as none.
pub(crate) fn load(app: &AppHandle) {
    let kept = file(app)
        .and_then(|file| fs::read(file).ok())
        .and_then(|bytes| serde_json::from_slice(&bytes).ok());

    if let (Some(kept), Ok(mut store)) = (kept, STORE.lock()) {
        *store = kept;
    }
}

fn save(app: &AppHandle) {
    let Some(file) = file(app) else { return };
    let written = STORE
        .lock()
        .ok()
        .and_then(|store| serde_json::to_vec(&*store).ok());

    // @hiaaryan: Written aside and swapped in: a quit half-way through would leave a file
    // that no longer reads, and every track to be heard again.
    if let Some(written) = written {
        let aside = file.with_extension("part");
        let kept = fs::write(&aside, written).and_then(|()| fs::rename(aside, file));
        logged(kept, "keep the analysis");
    }
}

// @hiaaryan: The sine and cosine of each step round the circle that `listen` turns by.
fn turns() -> Vec<(f32, f32)> {
    (0..SIZE / 2)
        .map(|step| (TAU * step as f32 / SIZE as f32).sin_cos())
        .collect()
}

// @hiaaryan: The loudest each pitch gets in one reading of `SIZE` samples, kept in `most`:
// faded at both ends, then the same transform the scope runs.
fn listen(sound: impl Iterator<Item = f32>, turns: &[(f32, f32)], most: &mut [f32]) {
    let (mut real, mut imaginary) = ([0f32; SIZE], [0f32; SIZE]);
    for (index, sample) in sound.enumerate() {
        let fade = 0.5 - 0.5 * (TAU * index as f32 / SIZE as f32).cos();
        real[index.reverse_bits() >> (usize::BITS - SIZE.trailing_zeros())] = sample * fade;
    }

    let mut size = 2;
    while size <= SIZE {
        let half = size / 2;
        for start in (0..SIZE).step_by(size) {
            for step in 0..half {
                let (low, high) = (start + step, start + step + half);
                let (sin, cos) = turns[step * (SIZE / size)];
                let re = real[high] * cos + imaginary[high] * sin;
                let im = imaginary[high] * cos - real[high] * sin;

                (real[high], imaginary[high]) = (real[low] - re, imaginary[low] - im);
                real[low] += re;
                imaginary[low] += im;
            }
        }
        size *= 2;
    }

    for (bin, most) in most.iter_mut().enumerate() {
        *most = most.max(real[bin].hypot(imaginary[bin]));
    }
}

// @hiaaryan: The steepest fall from one half kilohertz to the next above 10 kHz, in hertz to
// the nearest hundred. 0 when none is as steep as a cliff.
fn cliff(most: &[f32], rate: u32) -> u32 {
    // @hiaaryan: The sizes as the scope draws them: 0 at the floor, 1 at full scale.
    let level = |size: &f32| 1.0 - 20.0 * (size / (SIZE / 4) as f32 + 1e-9).log10() / FLOOR;
    let most: Vec<f32> = most.iter().map(level).map(|level| level.max(0.0)).collect();
    let band = (500 * SIZE + rate as usize / 2) / rate as usize;
    let mean = |from: usize| most[from..from + band].iter().sum::<f32>() / band as f32;
    let (mut cliff, mut drop) = (0, CLIFF);

    for bin in 20 * band..most.len().saturating_sub(band) {
        let fall = mean(bin - band) - mean(bin);
        if fall >= drop {
            (cliff, drop) = (bin, fall);
        }
    }

    ((cliff as f32 * rate as f32 / SIZE as f32 / 100.0).round() * 100.0) as u32
}

// @hiaaryan: How far a channel's second highest peak stands above its loudest fifth of blocks,
// each a block's doubled mean square and its peak.
fn range(mut blocks: Vec<(f64, f32)>) -> Option<f64> {
    blocks.sort_by(|a, b| b.1.total_cmp(&a.1));
    let peak = f64::from(blocks.get(1).or(blocks.first())?.1);

    blocks.sort_by(|a, b| b.0.total_cmp(&a.0));
    let loud = &blocks[..blocks.len().div_ceil(5)];
    let power = loud.iter().map(|block| block.0).sum::<f64>() / loud.len() as f64;

    Some(20.0 * (peak / power.sqrt()).log10()).filter(|range| range.is_finite())
}

fn measure(path: &str) -> Option<Analysis> {
    let options = ParseOptions::new().read_tags(false).read_cover_art(false);
    let tagged = Probe::open(path).ok()?.options(options).read().ok()?;
    let depth = tagged.properties().bit_depth();

    let mut decoder = Decoder::try_from(File::open(path).ok()?).ok()?;
    let (channels, rate) = (
        usize::from(decoder.channels().get()),
        decoder.sample_rate().get(),
    );
    let mut meter = EbuR128::new(channels as u32, rate, Mode::I).ok()?;

    let turns = turns();
    let mut most = [0f32; SIZE / 2];
    let mut blocks = vec![Vec::new(); channels];
    let (mut peak, mut clipped, mut run, mut whole) = (0f32, 0, 0, true);

    // @hiaaryan: Three seconds at a time, which is the block the DR figure is defined over.
    let span = 3 * rate as usize * channels;
    let mut block = Vec::with_capacity(span);
    loop {
        // @hiaaryan: A stop is heeded between blocks, so it takes effect in a few milliseconds.
        if !BUSY.load(Ordering::Acquire) {
            return None;
        }
        block.clear();
        block.extend(decoder.by_ref().take(span));
        if block.is_empty() {
            break;
        }
        meter.add_frames_f32(&block).ok()?;

        for (channel, blocks) in blocks.iter_mut().enumerate() {
            let (mut power, mut top) = (0f64, 0f32);
            for sample in block.iter().skip(channel).step_by(channels) {
                power += f64::from(sample * sample);
                top = top.max(sample.abs());
                whole &= (sample * 32768.0).fract() == 0.0;
            }
            blocks.push((2.0 * power * channels as f64 / block.len() as f64, top));
            peak = peak.max(top);
        }

        for frame in block.chunks_exact(channels) {
            if frame.iter().any(|sample| sample.abs() >= FULL) {
                run += 1;
                clipped += u32::from(run == 3);
            } else {
                run = 0;
            }
        }

        // @hiaaryan: Readings end to end, of the channels mixed to one as the scope mixes them.
        // Fewer leave the treble too thinly heard for its end to show as a cliff.
        for reading in block.chunks_exact(SIZE * channels) {
            let mixed = |frame: &[f32]| frame.iter().sum::<f32>() / channels as f32;
            listen(reading.chunks_exact(channels).map(mixed), &turns, &mut most);
        }
    }

    let ranges: Vec<f64> = blocks.into_iter().filter_map(range).collect();

    Some(Analysis {
        stamp: 0.0,
        // @hiaaryan: Silence measures as minus infinity, which JSON cannot hold.
        loudness: (meter.loudness_global().ok()? as f32).max(-70.0),
        // @hiaaryan: A float file can hold an infinite sample, which JSON cannot either.
        peak: peak.min(f32::MAX),
        range: (ranges.iter().sum::<f64>() / ranges.len().max(1) as f64) as f32,
        clipped,
        cutoff: cliff(&most, rate),
        rate,
        lossless: is_lossless(tagged.file_type(), depth),
        padded: whole && depth.is_some_and(|depth| depth > 16),
    })
}

// @hiaaryan: How far along a run is, sent as each file is done.
#[derive(Clone, Serialize)]
struct Progress {
    done: usize,
    of: usize,
}

// @hiaaryan: Hears every file under `folders` that is new or changed, and forgets those gone.
// One run at a time; a second asked for meanwhile is dropped.
pub(crate) fn run(app: &AppHandle, folders: Vec<PathBuf>) {
    if BUSY.swap(true, Ordering::Acquire) {
        return;
    }

    let walks: Vec<_> = folders.into_iter().map(walk).collect();
    // @hiaaryan: An unplugged drive walks as empty, and that must not forget what was on it.
    let whole = walks.iter().all(|walk| !walk.is_empty());
    let found: Vec<_> = walks.into_iter().flatten().collect();
    let stale: Vec<_> = STORE.lock().map_or_else(
        |_| Vec::new(),
        |mut store| {
            if whole {
                let here: HashSet<&str> = found.iter().map(|file| file.path.as_str()).collect();
                store.retain(|path, _| here.contains(path.as_str()));
            }

            let fresh = |path: &str, stamp| store.get(path).is_some_and(|kept| kept.stamp == stamp);
            found
                .iter()
                .filter(|file| !fresh(&file.path, file.stamp))
                .collect()
        },
    );

    // @hiaaryan: One file at a time, on this one thread, until the last or until told to stop.
    for (done, file) in stale.iter().enumerate() {
        // @hiaaryan: Said before the file is heard, so the page opens as soon as a run starts.
        let progress = Progress {
            done,
            of: stale.len(),
        };
        logged(app.emit("analysis", progress), "emit analysis");

        let heard = measure(&file.path);
        // @hiaaryan: A stop cuts the file short, and half a hearing of it is not worth keeping.
        if !BUSY.load(Ordering::Acquire) {
            break;
        }
        let heard = Analysis {
            stamp: file.stamp,
            ..heard.unwrap_or_default()
        };
        if let Ok(mut store) = STORE.lock() {
            store.insert(file.path.clone(), heard);
        }

        // @hiaaryan: Kept as it goes, so quitting part-way loses a few files, not the run.
        if done % 64 == 63 {
            save(app);
        }
    }

    save(app);
    stop();
    // @hiaaryan: None of none is how a run says it is over.
    logged(
        app.emit("analysis", Progress { done: 0, of: 0 }),
        "emit analysis",
    );
}

// @hiaaryan: A run under way ends within the block it is on. What it heard in full is kept.
pub(crate) fn stop() {
    BUSY.store(false, Ordering::Release);
}

#[cfg(test)]
mod tests {
    use super::*;

    // @hiaaryan: A tone of every third pitch up to `top` hertz at 48 kHz, as one reading sees it.
    fn heard(top: f32) -> u32 {
        let turns = turns();
        let mut most = [0f32; SIZE / 2];
        let tones = (top * SIZE as f32 / 48000.0) as usize / 3;
        let sound = (0..SIZE).map(|index| {
            let tone = |bin| (TAU * (3 * bin * index) as f32 / SIZE as f32).sin();
            (1..=tones).map(tone).sum::<f32>() / tones as f32
        });

        listen(sound, &turns, &mut most);
        cliff(&most, 48000)
    }

    #[test]
    fn a_cut_is_found_where_the_treble_ends() {
        assert!(heard(16000.0).abs_diff(16000) <= 200);
        assert_eq!(heard(24000.0), 0);
    }

    #[test]
    fn the_range_is_the_peak_over_the_loud_blocks() {
        // @hiaaryan: A full-scale sine: mean square a half, doubled to 1, under a peak of 1.
        assert_eq!(range(vec![(1.0, 1.0); 10]), Some(0.0));
        assert!(range(Vec::new()).is_none());
    }
}
