//! Reading tags off disk and caching album art.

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

#[derive(Debug, Serialize, Type)]
pub struct TrackMetadata {
    pub file: Vec<FileTags>,
    pub tags: Vec<MusicTags>,
    pub cover: Option<String>,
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

pub(crate) fn read_metadata(app: &AppHandle, path: String, want_cover: bool) -> Result<TrackMetadata, String> {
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
