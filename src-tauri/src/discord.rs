// @hiaaryan: Discord Rich Presence on its own thread: the handshake and artwork lookup both block.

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

// @hiaaryan: Application id from discord.com/developers/applications.
const APP_ID: &str = "1243707416588320800";

// @hiaaryan: Art Assets key on that same application, used when iTunes has no match.
const FALLBACK_IMAGE: &str = "wora-logo";

// @hiaaryan: Discord rate-limits presence writes, so bursts are coalesced rather than sent.
const MIN_UPDATE_INTERVAL: Duration = Duration::from_millis(1500);

// @hiaaryan: Discord is closed or dropped us; retry, but not hot.
const RECONNECT_INTERVAL: Duration = Duration::from_secs(15);

// @hiaaryan: Measured: the JP store matched none of Rumours, The Wall, Main Hoon Na or
// Rockstar; the US store matched all four.
const STOREFRONT: &str = "US";

// @hiaaryan: Apple's CDN encodes the size in the path, so a bigger cover costs nothing.
const ARTWORK_SMALL: &str = "100x100bb";
const ARTWORK_LARGE: &str = "512x512bb";

// @hiaaryan: Discord rejects anything outside this range.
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

pub(crate) struct DiscordPresence {
    tx: Sender<Presence>,
}

impl DiscordPresence {
    pub(crate) fn new() -> Self {
        let (tx, rx) = channel();
        thread::spawn(move || run(rx));
        Self { tx }
    }

    pub(crate) fn send(&self, update: Presence) {
        let _ = self.tx.send(update);
    }
}

// @hiaaryan: The track currently being presented, and the album its cover is looked up by.
struct Current {
    title: String,
    artist: String,
    duration: Option<Duration>,
    album: String,
    album_artist: String,
}

// @hiaaryan: Mirrors the player so a resume can rebuild timestamps without another poll.
// `at` is when `position` was true, as a write can come seconds after.
struct State {
    current: Option<Current>,
    playing: bool,
    position: Duration,
    at: Instant,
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
        at: Instant::now(),
    };
    let mut last_sent: Option<Instant> = None;

    while let Ok(update) = rx.recv() {
        apply(&mut state, update);

        // @hiaaryan: Fold everything already queued before touching the socket.
        loop {
            match rx.try_recv() {
                Ok(next) => apply(&mut state, next),
                Err(TryRecvError::Empty) => break,
                Err(TryRecvError::Disconnected) => return,
            }
        }

        if !connected {
            if last_connect_attempt.is_some_and(|attempt| attempt.elapsed() < RECONNECT_INTERVAL) {
                continue;
            }

            last_connect_attempt = Some(Instant::now());
            // @hiaaryan: A failure means Discord simply isn't running; not worth logging.
            if client.connect().is_err() {
                continue;
            }
            connected = true;
        }

        if let Some(sent) = last_sent {
            thread::sleep(MIN_UPDATE_INTERVAL.saturating_sub(sent.elapsed()));
        }

        // @hiaaryan: Looked up only here: with Discord there to show it, and for the one
        // track left after the fold. The album's name goes to Apple's search and nowhere else.
        let shown = state.current.as_ref().filter(|_| state.playing);
        let image =
            shown.and_then(|track| lookup_artwork(&mut artwork, &track.album, &track.album_artist));

        if write(&mut client, &state, image.as_deref()).is_err() {
            connected = false;
            last_connect_attempt = Some(Instant::now());
            let _ = client.close();
        }

        last_sent = Some(Instant::now());
    }
}

fn apply(state: &mut State, update: Presence) {
    state.at = Instant::now();

    match update {
        Presence::Track {
            title,
            artist,
            album,
            album_artist,
            duration,
        } => {
            state.current = Some(Current {
                // @hiaaryan: Album artist is the composer on soundtracks; fall back when untagged.
                album_artist: if album_artist.is_empty() {
                    artist.clone()
                } else {
                    album_artist
                },
                title,
                artist,
                duration,
                album,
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

fn write(
    client: &mut DiscordIpcClient,
    state: &State,
    image: Option<&str>,
) -> Result<(), RpcError> {
    // @hiaaryan: Matches the Deno original: nothing is shown while paused.
    let Some(current) = state.current.as_ref().filter(|_| state.playing) else {
        return client.clear_activity();
    };

    let title = clamp(&current.title);
    let artist = clamp(&current.artist);
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default();
    let start = millis(now) - millis(state.position + state.at.elapsed());

    let mut timestamps = Timestamps::new().start(start);
    if let Some(duration) = current.duration {
        timestamps = timestamps.end(start + millis(duration));
    }

    let assets = Assets::new().large_image(image.unwrap_or(FALLBACK_IMAGE));

    let activity = Activity::new()
        .activity_type(ActivityType::Listening)
        // @hiaaryan: Puts the artist in the member list rather than the app name.
        .status_display_type(StatusDisplayType::State)
        .details(title.as_str())
        .state(artist.as_str())
        .assets(assets)
        .timestamps(timestamps);

    client.set_activity(activity)
}

// @hiaaryan: Discord's timestamps are signed milliseconds.
fn millis(duration: Duration) -> i64 {
    i64::try_from(duration.as_millis()).unwrap_or(i64::MAX)
}

// @hiaaryan: Pads short values and truncates long ones; Discord rejects anything else.
fn clamp(value: &str) -> String {
    let count = value.chars().count();
    if count < MIN_FIELD {
        format!("{value:<MIN_FIELD$}")
    } else if count > MAX_FIELD {
        let kept: String = value.chars().take(MAX_FIELD - 3).collect();
        format!("{kept}...")
    } else {
        value.to_owned()
    }
}

// @hiaaryan: Cached per album; one record resolves to one cover.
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

    // @hiaaryan: A search that could not be made is not kept, and is tried again next time.
    let found = search_itunes(album, album_artist)?;
    cache.insert(key, found.clone());
    found
}

// @hiaaryan: Lowercased, punctuation to separators; both sides run through it, so
// "A.R. Rahman" agrees with itself.
fn normalize(value: &str) -> String {
    let cleaned: String = value
        .to_lowercase()
        .chars()
        .map(|c| if c.is_alphanumeric() { c } else { ' ' })
        .collect();

    cleaned.split_whitespace().collect::<Vec<_>>().join(" ")
}

// @hiaaryan: Either side may carry an edition or soundtrack suffix the other lacks.
fn loosely_equal(a: &str, b: &str) -> bool {
    let (a, b) = (normalize(a), normalize(b));
    !a.is_empty() && !b.is_empty() && (a.contains(&b) || b.contains(&a))
}

// @hiaaryan: "Album (Deluxe Edition)" is retried as "Album" when the full name finds nothing.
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
#[serde(rename_all = "camelCase")]
struct SearchResult {
    collection_name: Option<String>,
    artist_name: Option<String>,
    artwork_url100: Option<String>,
}

// @hiaaryan: Searches albums, not songs: name and artist must match, so a same-named single
// cannot win. `None` when Apple could not be asked, `Some(None)` when it has no such album.
fn search_itunes(album: &str, album_artist: &str) -> Option<Option<String>> {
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

        let found = client.get(url).send().and_then(|response| response.json());
        let SearchResponse { results } = found.ok()?;

        let matched = results.iter().find(|result| {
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
            return Some(
                result
                    .artwork_url100
                    .as_ref()
                    .map(|url| url.replace(ARTWORK_SMALL, ARTWORK_LARGE)),
            );
        }
    }

    Some(None)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalize_drops_punctuation_and_case() {
        assert_eq!(normalize("A.R. Rahman"), "a r rahman");
        assert_eq!(normalize("A.R.Rahman"), "a r rahman");
        assert_eq!(normalize("  Kabhi   Khushi  "), "kabhi khushi");
        // @hiaaryan: Accents survive: they are alphanumeric, and tags usually carry them too.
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
    fn clamp_respects_discord_bounds() {
        assert_eq!(clamp("a").len(), MIN_FIELD);
        assert_eq!(clamp(&"x".repeat(400)).chars().count(), MAX_FIELD);
        assert_eq!(clamp("Dreams"), "Dreams");
    }
}
