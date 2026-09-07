//! Discord Rich Presence, on its own thread: the IPC handshake and the iTunes
//! artwork lookup both block, and neither may reach the audio or media threads.

use std::collections::HashMap;
use std::sync::mpsc::{channel, Receiver, Sender, TryRecvError};
use std::thread;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use discord_rich_presence::activity::{
    Activity, ActivityType, Assets, StatusDisplayType, Timestamps,
};
use discord_rich_presence::error::Error as RpcError;
use discord_rich_presence::{DiscordIpc, DiscordIpcClient};
use serde::Deserialize;

/// Application id from discord.com/developers/applications.
/// Presence stays disabled while this is empty, so the app runs fine without one.
const APP_ID: &str = "1243707416588320800";

/// Art Assets key on that same application, used when iTunes has no match.
const FALLBACK_IMAGE: &str = "wora-logo";

/// Discord rate-limits presence writes, so bursts are coalesced rather than sent.
const MIN_UPDATE_INTERVAL: Duration = Duration::from_millis(1500);

/// Discord is closed or dropped us; retry, but not hot.
const RECONNECT_INTERVAL: Duration = Duration::from_secs(15);

/// Measured across a mixed library: the JP store returned no artist match for any of
/// Rumours, The Wall, Main Hoon Na or Rockstar, where US matched all four.
const STOREFRONT: &str = "US";

/// Apple's CDN encodes the size in the path, so a bigger cover costs nothing.
const ARTWORK_SMALL: &str = "100x100bb";
const ARTWORK_LARGE: &str = "512x512bb";

/// Discord rejects anything outside this range.
const MIN_FIELD: usize = 2;
const MAX_FIELD: usize = 128;

pub(crate) enum Presence {
    Track {
        title: String,
        artist: String,
        album: String,
        album_artist: String,
        duration: Option<Duration>,
    },
    Playback {
        playing: bool,
        position: Duration,
    },
}

#[derive(Clone)]
pub(crate) struct DiscordPresence {
    tx: Sender<Presence>,
}

impl DiscordPresence {
    /// `None` when no application id is configured; callers then skip presence entirely.
    pub(crate) fn new() -> Option<Self> {
        if APP_ID.is_empty() {
            return None;
        }

        let (tx, rx) = channel::<Presence>();
        thread::spawn(move || run(rx));
        Some(Self { tx })
    }

    pub(crate) fn send(&self, update: Presence) {
        let _ = self.tx.send(update);
    }
}

/// The track currently being presented, plus its resolved cover.
struct Current {
    title: String,
    artist: String,
    duration: Option<Duration>,
    image: Option<String>,
}

/// Mirrors the player so a resume can rebuild timestamps without another poll.
struct State {
    current: Option<Current>,
    playing: bool,
    position: Duration,
}

fn run(rx: Receiver<Presence>) {
    let mut client = DiscordIpcClient::new(APP_ID);
    let mut connected = false;
    let mut last_connect_attempt: Option<Instant> = None;
    let mut artwork: HashMap<String, Option<String>> = HashMap::new();
    let mut state = State {
        current: None,
        playing: false,
        position: Duration::ZERO,
    };
    let mut last_sent: Option<Instant> = None;

    while let Ok(update) = rx.recv() {
        apply(&mut state, &mut artwork, update);

        // Fold everything already queued before touching the socket.
        loop {
            match rx.try_recv() {
                Ok(next) => apply(&mut state, &mut artwork, next),
                Err(TryRecvError::Empty) => break,
                Err(TryRecvError::Disconnected) => return,
            }
        }

        if !connected {
            let due = match last_connect_attempt {
                Some(attempt) => attempt.elapsed() >= RECONNECT_INTERVAL,
                None => true,
            };
            if !due {
                continue;
            }

            last_connect_attempt = Some(Instant::now());
            match client.connect() {
                Ok(()) => connected = true,
                // Discord simply isn't running; that is not an error worth logging loudly.
                Err(_) => continue,
            }
        }

        if let Some(sent) = last_sent {
            let waited = sent.elapsed();
            if waited < MIN_UPDATE_INTERVAL {
                thread::sleep(MIN_UPDATE_INTERVAL - waited);
            }
        }

        if write(&mut client, &state).is_err() {
            connected = false;
            last_connect_attempt = Some(Instant::now());
            let _ = client.close();
        }

        last_sent = Some(Instant::now());
    }
}

fn apply(state: &mut State, artwork: &mut HashMap<String, Option<String>>, update: Presence) {
    match update {
        Presence::Track {
            title,
            artist,
            album,
            album_artist,
            duration,
        } => {
            // Album artist is the composer on soundtracks; fall back when it is untagged.
            let searched = if album_artist.is_empty() {
                &artist
            } else {
                &album_artist
            };
            let image = lookup_artwork(artwork, &album, searched);
            state.current = Some(Current {
                title,
                artist,
                duration,
                image,
            });
            state.playing = true;
            state.position = Duration::ZERO;
        }
        Presence::Playback { playing, position } => {
            state.playing = playing;
            state.position = position;
        }
    }
}

fn write(client: &mut DiscordIpcClient, state: &State) -> Result<(), RpcError> {
    let Some(current) = state.current.as_ref() else {
        return client.clear_activity();
    };

    // Matches the Deno original: nothing is shown while paused.
    if !state.playing {
        return client.clear_activity();
    }

    let title = clamp(&current.title);
    let artist = clamp(&current.artist);
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as i64;
    let start = now - state.position.as_millis() as i64;

    let mut timestamps = Timestamps::new().start(start);
    if let Some(duration) = current.duration {
        timestamps = timestamps.end(start + duration.as_millis() as i64);
    }

    let assets = Assets::new().large_image(current.image.as_deref().unwrap_or(FALLBACK_IMAGE));

    let activity = Activity::new()
        .activity_type(ActivityType::Listening)
        // Puts the artist in the member list rather than the app name.
        .status_display_type(StatusDisplayType::State)
        .details(title.as_str())
        .state(artist.as_str())
        .assets(assets)
        .timestamps(timestamps);

    client.set_activity(activity)
}

/// Pads short values and truncates long ones; Discord rejects anything else.
fn clamp(value: &str) -> String {
    let count = value.chars().count();
    if count < MIN_FIELD {
        format!("{value:<width$}", width = MIN_FIELD)
    } else if count > MAX_FIELD {
        let kept: String = value.chars().take(MAX_FIELD - 3).collect();
        format!("{kept}...")
    } else {
        value.to_owned()
    }
}

/// Cached per album; one record resolves to one cover.
fn lookup_artwork(
    cache: &mut HashMap<String, Option<String>>,
    album: &str,
    album_artist: &str,
) -> Option<String> {
    if album.is_empty() || album_artist.is_empty() {
        return None;
    }

    let key = format!("{}\u{1}{}", normalize(album_artist), normalize(album));
    if let Some(hit) = cache.get(&key) {
        return hit.clone();
    }

    let found = search_itunes(album, album_artist);
    cache.insert(key, found.clone());
    found
}

/// Lowercased, punctuation turned into separators, whitespace collapsed. Both sides
/// of a comparison go through it, so "A.R. Rahman" and "A.R.Rahman" agree.
fn normalize(value: &str) -> String {
    let cleaned: String = value
        .to_lowercase()
        .chars()
        .map(|c| if c.is_alphanumeric() { c } else { ' ' })
        .collect();

    cleaned.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// Either side may carry an edition or soundtrack suffix the other lacks.
fn loosely_equal(a: &str, b: &str) -> bool {
    let (a, b) = (normalize(a), normalize(b));
    !a.is_empty() && !b.is_empty() && (a.contains(&b) || b.contains(&a))
}

/// "Album (Deluxe Edition)" is retried as "Album" when the full name finds nothing.
fn without_edition(album: &str) -> Option<&str> {
    let trimmed = album.trim_end();
    let open = trimmed.strip_suffix(')')?.rfind('(')?;
    let base = trimmed[..open].trim();
    (!base.is_empty()).then_some(base)
}

#[derive(Deserialize)]
struct SearchResponse {
    results: Vec<SearchResult>,
}

#[derive(Deserialize)]
struct SearchResult {
    #[serde(rename = "collectionName")]
    collection_name: Option<String>,
    #[serde(rename = "artistName")]
    artist_name: Option<String>,
    #[serde(rename = "artworkUrl100")]
    artwork_url100: Option<String>,
}

/// Searches albums, not songs: only the cover is wanted and one lookup serves the record.
/// Both the name and the artist must match, so a same-named single cannot win.
fn search_itunes(album: &str, album_artist: &str) -> Option<String> {
    let client = reqwest::blocking::Client::builder()
        .timeout(Duration::from_secs(6))
        .build()
        .ok()?;

    for name in [Some(album), without_edition(album)].into_iter().flatten() {
        let term = format!("{name} {album_artist}");
        let Ok(url) = url::Url::parse_with_params(
            "https://itunes.apple.com/search",
            &[
                ("media", "music"),
                ("entity", "album"),
                ("country", STOREFRONT),
                ("limit", "25"),
                ("term", term.as_str()),
            ],
        ) else {
            continue;
        };

        let Ok(response) = client.get(url).send() else {
            continue;
        };
        let Ok(response) = response.json::<SearchResponse>() else {
            continue;
        };

        let matched = response.results.iter().find(|result| {
            let name_ok = result
                .collection_name
                .as_deref()
                .is_some_and(|found| loosely_equal(name, found));
            let artist_ok = result
                .artist_name
                .as_deref()
                .is_some_and(|found| loosely_equal(album_artist, found));
            name_ok && artist_ok
        });

        if let Some(result) = matched {
            return result
                .artwork_url100
                .as_ref()
                .map(|url| url.replace(ARTWORK_SMALL, ARTWORK_LARGE));
        }
    }

    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalize_drops_punctuation_and_case() {
        assert_eq!(normalize("A.R. Rahman"), "a r rahman");
        assert_eq!(normalize("A.R.Rahman"), "a r rahman");
        assert_eq!(normalize("  Kabhi   Khushi  "), "kabhi khushi");
        // Accents survive: they are alphanumeric, and tags usually carry them too.
        assert_eq!(normalize("Sigur Rós!"), "sigur rós");
        assert_eq!(
            normalize("Godspeed You! Black Emperor"),
            "godspeed you black emperor"
        );
    }

    #[test]
    fn loose_match_tolerates_edition_suffixes() {
        assert!(loosely_equal(
            "Main Hoon Na",
            "Main Hoon Na (Original Motion Picture Soundtrack)"
        ));
        assert!(loosely_equal(
            "A Night at the Opera (Deluxe)",
            "A Night At The Opera"
        ));
        assert!(!loosely_equal("Rumours", "Tusk"));
        assert!(!loosely_equal("", "Rumours"));
    }

    #[test]
    fn edition_suffix_is_stripped_once() {
        assert_eq!(without_edition("Rumours (Deluxe Edition)"), Some("Rumours"));
        assert_eq!(without_edition("Rumours"), None);
        assert_eq!(without_edition("(Deluxe)"), None);
    }

    #[test]
    fn cache_key_separates_albums_not_format_args() {
        // `\u{1}` must stay an escape, not a positional argument.
        let key = format!(
            "{}\u{1}{}",
            normalize("Queen"),
            normalize("A Night at the Opera")
        );
        assert_eq!(key, "queen\u{1}a night at the opera");
    }

    #[test]
    fn clamp_respects_discord_bounds() {
        assert_eq!(clamp("a").len(), MIN_FIELD);
        assert_eq!(clamp(&"x".repeat(400)).chars().count(), MAX_FIELD);
        assert_eq!(clamp("Dreams"), "Dreams");
    }
}
