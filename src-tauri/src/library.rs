// @hiaaryan: Reading tags off disk and caching album art.

use image::{codecs::jpeg::JpegEncoder, imageops::FilterType};
use lofty::{
    config::ParseOptions,
    file::{AudioFile, FileType, TaggedFile, TaggedFileExt},
    picture::{Picture, PictureType},
    prelude::{Accessor, ItemKey},
    probe::Probe,
    tag::{ItemValue, Tag},
};
use serde::Serialize;
use specta::Type;
use std::{
    collections::{hash_map::DefaultHasher, HashMap, HashSet},
    fs,
    hash::{Hash, Hasher},
    io::Cursor,
    path::{Path, PathBuf},
    sync::{Arc, LazyLock, Mutex, OnceLock},
    thread,
    time::UNIX_EPOCH,
};
use tauri::{AppHandle, Manager};

use crate::logged;

// @hiaaryan: The kinds of file wora plays, told by extension.
const AUDIO: [&str; 8] = ["mp3", "wav", "ogg", "flac", "aac", "m4a", "aiff", "aif"];

// @hiaaryan: An audio file and when it last changed, in milliseconds. A scan compares the
// stamp with the one it kept, and reads the file again only when the two differ.
#[derive(Serialize, Type)]
pub struct Found {
    pub path: String,
    pub stamp: f64,
}

// @hiaaryan: Every audio file under `folder`. A directory that cannot be read is passed
// over, so a folder that is gone comes back as no files at all.
pub(crate) fn walk(folder: PathBuf) -> Vec<Found> {
    let mut found = Vec::new();
    // @hiaaryan: Each real folder once, so a link back to a parent is not walked without end.
    let mut seen: HashSet<_> = fs::canonicalize(&folder).into_iter().collect();
    let mut pending = vec![folder];

    while let Some(directory) = pending.pop() {
        for entry in fs::read_dir(directory).into_iter().flatten().flatten() {
            let path = entry.path();

            // @hiaaryan: Hidden names are the system's own: `.DS_Store`, and the `._` twin
            // macOS leaves beside each file on a drive that is not its own.
            if entry.file_name().as_encoded_bytes().starts_with(b".") {
                continue;
            }

            // @hiaaryan: A link is followed to see what it leads to, as music is often behind one.
            let folder = |kind: fs::FileType| kind.is_dir() || kind.is_symlink() && path.is_dir();
            if entry.file_type().is_ok_and(folder) {
                if fs::canonicalize(&path).is_ok_and(|real| seen.insert(real)) {
                    pending.push(path);
                }
                continue;
            }

            let audio = path
                .extension()
                .and_then(|extension| extension.to_str())
                .is_some_and(|extension| {
                    AUDIO
                        .iter()
                        .any(|kind| extension.eq_ignore_ascii_case(kind))
                });
            if !audio {
                continue;
            }

            let changed = fs::metadata(&path)
                .and_then(|details| details.modified())
                .ok()
                .and_then(|time| time.duration_since(UNIX_EPOCH).ok());

            if let (Some(changed), Ok(path)) = (changed, path.into_os_string().into_string()) {
                found.push(Found {
                    path,
                    stamp: changed.as_millis() as f64,
                });
            }
        }
    }

    found
}

#[derive(Serialize, Type)]
pub struct AlbumTags {
    pub name: String,
    pub artist: String,
    pub year: u32,
}

#[derive(Serialize, Type)]
pub struct MusicTags {
    pub title: String,
    pub artist: String,
    pub album: AlbumTags,
    pub track: u32,
    pub disc: u32,
}

#[derive(Serialize, Type)]
pub struct FileTags {
    pub path: String,
    pub duration: f64,
    pub bit_depth: u8,
    pub sample_rate: u32,
    pub lossless: bool,
    pub hi_res: bool,
}

// @hiaaryan: Reads a positional tag, which is sometimes written "5/12"; 0 means untagged.
fn tag_number(tag: &Tag, key: ItemKey) -> u32 {
    tag.get_string(key)
        .and_then(|value| value.split('/').next())
        .and_then(|value| value.trim().parse().ok())
        .unwrap_or_default()
}

// @hiaaryan: Whether the samples exceed CD quality; orthogonal to [`is_lossless`].
fn is_hi_res(bit_depth: Option<u8>, sample_rate: Option<u32>) -> bool {
    bit_depth.is_some_and(|depth| depth > 16) || sample_rate.is_some_and(|rate| rate > 44100)
}

// @hiaaryan: Whether the codec is lossless; MP4 is ambiguous so bit depth stands in.
pub(crate) fn is_lossless(file_type: FileType, bit_depth: Option<u8>) -> bool {
    match file_type {
        FileType::Flac | FileType::Wav | FileType::Aiff => true,
        FileType::Mp4 => bit_depth.is_some(),
        _ => false,
    }
}

#[derive(Serialize, Type)]
pub struct TrackMetadata {
    pub file: FileTags,
    // @hiaaryan: `None` for a file that carries no tags at all.
    pub tags: Option<MusicTags>,
    pub cover: Option<String>,
}

// @hiaaryan: Longest edge of a cached cover; the grid draws 224 CSS px, 448 on a 2x display.
const COVER_MAX_EDGE: u32 = 512;

// @hiaaryan: JPEG quality for cached covers: indistinguishable at that size, a few MB in total.
const COVER_QUALITY: u8 = 82;

// @hiaaryan: The covers being made now, by where they will be: a scan reads an album's tracks
// side by side, and each would otherwise decode and shrink the same picture.
type Making = Mutex<HashMap<PathBuf, Arc<OnceLock<Option<String>>>>>;
static MAKING: LazyLock<Making> = LazyLock::new(Mutex::default);

// @hiaaryan: The album's cover, downscaled into `<app data>/albums`; always JPEG so the path
// is known first. Most tracks find it there already, and their own picture is never read.
fn cache_cover(app: &AppHandle, album: &AlbumTags, path: &str) -> Option<String> {
    // @hiaaryan: Keyed on the album identity the DB is unique on; a new size is a new name.
    let mut hasher = DefaultHasher::new();
    album.name.hash(&mut hasher);
    album.artist.hash(&mut hasher);

    let directory = logged(app.path().app_data_dir(), "resolve the app data dir")?.join("albums");
    let file = directory.join(format!("{:016x}-{COVER_MAX_EDGE}.jpg", hasher.finish()));
    let cached = || Some(file.to_string_lossy().into_owned());

    if file.exists() {
        return cached();
    }

    // @hiaaryan: The first to ask makes it, and the rest wait here for what that came to.
    let making = MAKING.lock().ok()?.entry(file.clone()).or_default().clone();
    let made =
        making.get_or_init(|| make_cover(album, path, &directory, &file).and_then(|()| cached()));
    if let Ok(mut all) = MAKING.lock() {
        all.remove(&file);
    }

    made.clone()
}

fn make_cover(album: &AlbumTags, path: &str, directory: &Path, file: &Path) -> Option<()> {
    let tagged = probe(path, true).ok()?;
    let picture = tagged.tags().iter().find_map(front)?;
    let decoded = logged(
        image::load_from_memory(picture.data()),
        format_args!("decode the cover of {}", album.name),
    )?;

    // @hiaaryan: Fits inside the box and keeps the aspect ratio rather than squashing.
    let resized = if decoded.width() > COVER_MAX_EDGE || decoded.height() > COVER_MAX_EDGE {
        decoded.resize(COVER_MAX_EDGE, COVER_MAX_EDGE, FilterType::Lanczos3)
    } else {
        decoded
    };

    let mut encoded = Vec::new();
    logged(
        JpegEncoder::new_with_quality(&mut encoded, COVER_QUALITY)
            .encode_image(&resized.into_rgb8()),
        format_args!("encode the cover of {}", album.name),
    )?;
    logged(
        fs::create_dir_all(directory),
        format_args!("create {}", directory.display()),
    )?;

    // @hiaaryan: Threads race on this path, so write aside and rename: the swap is atomic.
    let staged = file.with_extension(format!("jpg.{:?}", thread::current().id()));
    logged(
        fs::write(&staged, &encoded),
        format_args!("write the cover {}", staged.display()),
    )?;

    let placed = logged(
        fs::rename(&staged, file),
        format_args!("place the cover {}", file.display()),
    );
    if placed.is_none() {
        let _ = fs::remove_file(&staged);
    }

    placed
}

// @hiaaryan: A file with its tags, and with its pictures only when they are wanted.
fn probe(path: &str, pictures: bool) -> Result<TaggedFile, String> {
    let options = ParseOptions::new().read_cover_art(pictures);
    Probe::open(path)
        .and_then(|probe| probe.options(options).read())
        .map_err(|e| format!("failed to read {path}: {e}"))
}

// @hiaaryan: The tag to believe: the format's own kind before any other, as an MP3's older,
// shorter tag comes after its full one.
fn chief(tagged: &TaggedFile) -> Option<&Tag> {
    tagged.primary_tag().or_else(|| tagged.first_tag())
}

// @hiaaryan: A tag's cover: the picture marked as the front, or else the first it carries.
fn front(tag: &Tag) -> Option<&Picture> {
    tag.get_picture_type(PictureType::CoverFront)
        .or_else(|| tag.pictures().first())
}

pub(crate) fn read_metadata(app: &AppHandle, path: &str) -> Result<TrackMetadata, String> {
    let tagged = probe(path, false)?;

    let properties = tagged.properties();
    let tags = chief(&tagged).map(|tag| {
        let text = |key| tag.get_string(key).unwrap_or_default().to_string();

        MusicTags {
            title: text(ItemKey::TrackTitle),
            artist: text(ItemKey::TrackArtist),
            album: AlbumTags {
                name: text(ItemKey::AlbumTitle),
                artist: tag
                    .get_string(ItemKey::AlbumArtist)
                    .unwrap_or("Unknown Artist")
                    .to_string(),
                // @hiaaryan: Read as a date: most files carry a whole one, not a bare year.
                year: tag.date().map_or(0, |date| date.year.into()),
            },
            track: tag_number(tag, ItemKey::TrackNumber),
            disc: tag_number(tag, ItemKey::DiscNumber),
        }
    });

    let lossless = is_lossless(tagged.file_type(), properties.bit_depth());
    let file = FileTags {
        path: path.to_owned(),
        duration: properties.duration().as_secs_f64(),
        sample_rate: properties.sample_rate().unwrap_or_default(),
        bit_depth: properties.bit_depth().unwrap_or_default(),
        lossless,
        // @hiaaryan: Only meaningful alongside `lossless`: lossy files report high rates too.
        hi_res: lossless && is_hi_res(properties.bit_depth(), properties.sample_rate()),
    };

    let cover = tags
        .as_ref()
        .and_then(|tags| cache_cover(app, &tags.album, path));

    Ok(TrackMetadata { file, tags, cover })
}

// @hiaaryan: What a track's level rests on: its own tags, or what the audit measured.
#[derive(Clone, Copy, PartialEq, Serialize, Type)]
#[serde(rename_all = "lowercase")]
pub(crate) enum Basis {
    Tags,
    Audit,
}

// @hiaaryan: What ReplayGain multiplies a track by: its tags' word, the album's pair before
// its own, or else what it measured at. A boost stops where the peak would clip.
pub(crate) fn gain(path: &str) -> (f32, Basis) {
    let options = ParseOptions::new()
        .read_properties(false)
        .read_cover_art(false);
    let tagged = Probe::open(path).and_then(|probe| probe.options(options).read());

    // @hiaaryan: Written as "-7.52 dB", and the peak as a bare number.
    let number = |key| {
        let unit = |letter: char| letter.is_alphabetic() || letter == ' ';
        let read = |tag: &Tag| tag.get_string(key)?.trim_end_matches(unit).parse().ok();
        tagged
            .iter()
            .flat_map(|tagged| tagged.tags())
            .find_map(read)
    };

    [
        (ItemKey::ReplayGainAlbumGain, ItemKey::ReplayGainAlbumPeak),
        (ItemKey::ReplayGainTrackGain, ItemKey::ReplayGainTrackPeak),
    ]
    .into_iter()
    .find_map(|(gain, peak)| {
        let (decibels, peak): (f32, f32) = (number(gain)?, number(peak).unwrap_or(1.0));
        Some((10f32.powf(decibels / 20.0).min(peak.recip()), Basis::Tags))
    })
    .or_else(|| Some((crate::analysis::level(path)?, Basis::Audit)))
    .unwrap_or((1.0, Basis::Tags))
}

// @hiaaryan: All a file says about itself, as names and values ready to show.
#[derive(Serialize, Type)]
pub struct Details {
    pub file: Vec<(String, String)>,
    pub tags: Vec<(String, String)>,
}

// @hiaaryan: What the file measured at, once it has been heard through.
fn measured(path: &str) -> [(&'static str, Option<String>); 4] {
    let heard = crate::analysis::of(path).filter(|heard| heard.peak > 0.0);
    let said = |say: fn(&crate::analysis::Analysis) -> String| heard.as_ref().map(say);

    [
        (
            "Loudness",
            said(|heard| format!("{:.1} LUFS", heard.loudness)),
        ),
        (
            "Peak",
            said(|heard| format!("{:.1} dBFS", 20.0 * heard.peak.log10())),
        ),
        (
            "Dynamic Range",
            said(|heard| format!("DR {:.0}", heard.range)),
        ),
        ("Clipped", said(|heard| format!("{} times", heard.clipped))),
    ]
}

pub(crate) fn details(path: &str) -> Result<Details, String> {
    let tagged = probe(path, true)?;

    let (properties, tag) = (tagged.properties(), chief(&tagged));
    let seconds = properties.duration().as_secs();

    // @hiaaryan: Only its header is read for the size, so the picture is never decoded.
    let cover = tag.and_then(front).map(|picture| {
        let kind = picture.mime_type().map_or("image", |kind| kind.as_str());
        let weight = format!("{:.1} MB", picture.data().len() as f64 / 1e6);

        image::ImageReader::new(Cursor::new(picture.data()))
            .with_guessed_format()
            .ok()
            .and_then(|reader| reader.into_dimensions().ok())
            .map_or_else(
                || format!("{kind}, {weight}"),
                |(width, height)| format!("{width} × {height}, {kind}, {weight}"),
            )
    });

    let file = [
        ("Format", Some(format!("{:?}", tagged.file_type()))),
        (
            "Size",
            fs::metadata(path)
                .ok()
                .map(|file| format!("{:.1} MB", file.len() as f64 / 1e6)),
        ),
        (
            "Duration",
            Some(format!("{}:{:02}", seconds / 60, seconds % 60)),
        ),
        (
            "Sample Rate",
            properties
                .sample_rate()
                .map(|rate| format!("{} kHz", f64::from(rate) / 1000.0)),
        ),
        (
            "Bit Depth",
            properties.bit_depth().map(|depth| format!("{depth} bit")),
        ),
        (
            "Channels",
            properties.channels().map(|channels| channels.to_string()),
        ),
        (
            "Audio Bitrate",
            properties
                .audio_bitrate()
                .map(|rate| format!("{rate} kbps")),
        ),
        (
            "Overall Bitrate",
            properties
                .overall_bitrate()
                .map(|rate| format!("{rate} kbps")),
        ),
        ("Tag Format", tag.map(|tag| format!("{:?}", tag.tag_type()))),
        ("Cover", cover),
    ]
    .into_iter()
    .chain(measured(path))
    .filter_map(|(name, value)| Some((name.to_owned(), value?)))
    .collect();

    // @hiaaryan: Named as lofty names them, "TrackTitle"; the UI sets the words apart.
    let mut tags: Vec<_> = tag
        .into_iter()
        .flat_map(|tag| tag.items())
        // @hiaaryan: The words of the song are the lyrics card's to show, not a row's.
        .filter(|item| !matches!(item.key(), ItemKey::Lyrics | ItemKey::UnsyncLyrics))
        .map(|item| {
            let value = match item.value() {
                ItemValue::Text(text) | ItemValue::Locator(text) => text.clone(),
                ItemValue::Binary(data) => format!("{} bytes", data.len()),
            };

            (format!("{:?}", item.key()), value)
        })
        // @hiaaryan: A tag a file carries with nothing in it is not worth a row.
        .filter(|(_, value)| !value.trim().is_empty())
        .collect();

    // @hiaaryan: By name, which puts the album's, the disc's and the track's own side by side.
    tags.sort();

    Ok(Details { file, tags })
}
