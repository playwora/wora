import type { MusicTags } from "@/bindings";

// @hiaaryan: A search hit from lrclib, narrowed to the fields this module reads.
interface LrcLibSong {
  duration: number;
  syncedLyrics: string | null;
  plainLyrics: string | null;
  hasWordSync?: boolean;
  // @hiaaryan: lrclib's own YAML format. The only field that carries per-word timing.
  lyricsfile?: string | null;
}

// @hiaaryan: A lyricsfile line as the view wants it: real times in ms, no lead applied.
export interface TimedWord {
  text: string;
  start: number;
  end?: number;
}

export interface TimedLine {
  text: string;
  start: number;
  end?: number;
  words?: TimedWord[];
}

// @hiaaryan: What a successful lookup yields; import this rather than restating the shape.
export interface Lyrics {
  type: "synced" | "plain";
  lyrics: string;
  // @hiaaryan: Present only when the hit is word-synced. Its lines are a different
  // transcription from `lyrics`, split differently, so it replaces them rather than adding to them.
  lines?: TimedLine[];
}

const time = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) ? value : undefined;

// @hiaaryan: Everything here came off the network, so each field is checked rather than cast.
// `undefined` means "not usable as word-synced" and the caller falls back to the LRC text.
async function readLyricsfile(
  source: string,
): Promise<TimedLine[] | undefined> {
  let lines: unknown;

  try {
    // @hiaaryan: Loaded here, not at the top: the parser is the size of the rest of the
    // lyrics code several times over, and only a word-synced hit ever needs it.
    const { parse } = await import("yaml");
    lines = (parse(source) as { lines?: unknown } | null)?.lines;
  } catch {
    return undefined;
  }

  if (!Array.isArray(lines)) return undefined;

  const read: TimedLine[] = [];

  for (const line of lines as Record<string, unknown>[]) {
    const start = time(line?.start_ms);
    if (start === undefined) continue;

    const words = Array.isArray(line.words)
      ? (line.words as Record<string, unknown>[]).flatMap((word) => {
          const at = time(word?.start_ms);

          return at === undefined || word.text == null
            ? []
            : [{ text: String(word.text), start: at, end: time(word.end_ms) }];
        })
      : [];

    read.push({
      // @hiaaryan: A bare `text:` parses to null; that is an instrumental gap, not a missing line.
      text: line.text == null ? "" : String(line.text),
      start,
      end: time(line.end_ms),
      words: words.length > 0 ? words : undefined,
    });
  }

  return read.some((line) => line.words) ? read : undefined;
}

const STAMP = /^\[(\d+):(\d+(?:\.\d+)?)\]\s*(.*)$/;

const bare = (text: string) =>
  text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");

// @hiaaryan: How far a typical line may start from the entry's own LRC and still be trusted.
const DRIFT_MS = 250;

// @hiaaryan: lrclib holds word timings that are seconds out. The same entry's LRC is the check.
function agrees(lines: TimedLine[], lrc: string) {
  const stamps = lrc.split("\n").flatMap((row) => {
    const [, minutes, seconds, text] = row.trim().match(STAMP) ?? [];

    return minutes
      ? [{ at: (+minutes * 60 + +seconds) * 1000, text: bare(text) }]
      : [];
  });

  const gaps: number[] = [];
  let cursor = 0;

  for (const line of lines) {
    const text = bare(line.text);
    if (!text) continue;

    // @hiaaryan: Looked for a few rows on, as the two are not always split into the same lines.
    const at = stamps
      .slice(cursor, cursor + 4)
      .findIndex((stamp) => stamp.text === text);
    if (at === -1) continue;

    gaps.push(Math.abs(stamps[cursor + at].at - line.start));
    cursor += at + 1;
  }

  // @hiaaryan: The median, so one stray line does not condemn the rest. Nothing to compare passes.
  return (gaps.sort((a, b) => a - b)[gaps.length >> 1] ?? 0) <= DRIFT_MS;
}

const TIMEOUT_MS = 8000;

const rank = (song: LrcLibSong) =>
  song.hasWordSync && song.lyricsfile ? 2 : song.syncedLyrics ? 1 : 0;

export const fetchLyrics = async (
  metadata: MusicTags,
  duration: number,
): Promise<Lyrics | undefined> => {
  // @hiaaryan: Without the timeout the request can hang forever, and so can the card's
  // spinner. A status outside 2xx is an error like any other, so the caller clears the card.
  const response = await fetch(
    `https://lrclib.net/api/search?${new URLSearchParams({
      q: `${metadata.title} ${metadata.artist}`,
    })}`,
    { signal: AbortSignal.timeout(TIMEOUT_MS) },
  );

  if (!response.ok) throw new Error(`lrclib answered ${response.status}`);

  const found = (await response.json()) as LrcLibSong[];

  const off = (song: LrcLibSong) => Math.abs(song.duration - duration);

  const songs = found.filter(
    (song) =>
      off(song) <= 2.5 &&
      (song.syncedLyrics !== null || song.plainLyrics !== null),
  );

  // @hiaaryan: Word-synced, then line-synced, then plain. Within a rank the nearest in
  // length comes first: it is the likeliest to be this very recording.
  songs.sort((a, b) => rank(b) - rank(a) || off(a) - off(b));

  // @hiaaryan: The word-synced hits come first: the first one whose timing holds up is taken.
  for (const song of songs) {
    if (!song.hasWordSync || !song.lyricsfile) break;

    const lines = await readLyricsfile(song.lyricsfile);
    const lyrics = song.syncedLyrics ?? "";

    if (lines && agrees(lines, lyrics)) {
      return { type: "synced", lyrics, lines };
    }
  }

  const synced = songs.find((song) => song.syncedLyrics);

  if (synced?.syncedLyrics) {
    return { type: "synced", lyrics: synced.syncedLyrics };
  }

  const plain = songs.find((song) => song.plainLyrics);

  if (plain?.plainLyrics) {
    return { type: "plain", lyrics: plain.plainLyrics };
  }
};
