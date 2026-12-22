// @hiaaryan: Reading tags off disk and caching album art.

use image::{codecs::jpeg::JpegEncoder, imageops::FilterType};
use lofty::{
    file::{AudioFile, FileType, TaggedFileExt},
    picture::Picture,
    prelude::ItemKey,
    probe::Probe,
};
use serde::Serialize;
use specta::Type;
use std::{
    collections::hash_map::DefaultHasher,
    fs,
    hash::{Hash, Hasher},
    thread,
};
use tauri::{AppHandle, Manager};

use crate::logged;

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

// @hiaaryan: Reads a positional tag, which is sometimes written "5/12"; 0 means untagged.
fn tag_number(tag: &lofty::tag::Tag, key: ItemKey) -> u32 {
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
fn is_lossless(file_type: FileType, bit_depth: Option<u8>) -> bool {
    match file_type {
        FileType::Flac | FileType::Wav | FileType::Aiff | FileType::Ape | FileType::WavPack => true,
        FileType::Mp4 => bit_depth.is_some(),
        _ => false,
    }
}

#[derive(Debug, Serialize, Type)]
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

// @hiaaryan: Writes a downscaled cover to `<app data>/albums`; always JPEG so the path is known first.
fn cache_cover(app: &AppHandle, album: &AlbumTags, picture: &Picture) -> Option<String> {
    // @hiaaryan: Keyed on the album identity the DB is unique on; size in the name self-invalidates.
    let mut hasher = DefaultHasher::new();
    album.name.hash(&mut hasher);
    album.artist.hash(&mut hasher);

    let directory = logged(app.path().app_data_dir(), "resolve the app data dir")?.join("albums");
    let file = directory.join(format!("{:016x}-{COVER_MAX_EDGE}.jpg", hasher.finish()));
    let cached = || Some(file.to_string_lossy().into_owned());

    if file.exists() {
        return cached();
    }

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
        JpegEncoder::new_with_quality(&mut encoded, COVER_QUALITY).encode_image(&resized.to_rgb8()),
        format_args!("encode the cover of {}", album.name),
    )?;
    logged(
        fs::create_dir_all(&directory),
        format_args!("create {}", directory.display()),
    )?;

    // @hiaaryan: Threads race on this path, so write aside and rename: the swap is atomic.
    let staged = file.with_extension(format!("jpg.{:?}", thread::current().id()));
    logged(
        fs::write(&staged, &encoded),
        format_args!("write the cover {}", staged.display()),
    )?;

    if logged(
        fs::rename(&staged, &file),
        format_args!("place the cover {}", file.display()),
    )
    .is_none()
    {
        let _ = fs::remove_file(&staged);
        return None;
    }

    cached()
}

pub(crate) fn read_metadata(app: &AppHandle, path: &str) -> Result<TrackMetadata, String> {
    let tagged = Probe::open(path)
        .and_then(Probe::read)
        .map_err(|e| format!("failed to read {path}: {e}"))?;

    let properties = tagged.properties();
    let tags = tagged.tags().last().map(|tag| {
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
                year: text(ItemKey::RecordingDate).parse().unwrap_or_default(),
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

    let cover = tagged
        .tags()
        .iter()
        .find_map(|tag| tag.pictures().first())
        .zip(tags.as_ref())
        .and_then(|(picture, tags)| cache_cover(app, &tags.album, picture));

    Ok(TrackMetadata { file, tags, cover })
}
