import fs from "fs";
import path from "path";
import crypto from "crypto";
import { app, shell } from "electron";
import os from "os";
import { parseFile } from "music-metadata";
import { AUDIO_EXTENSIONS } from "./db/scanner";

/*
 * Download importer.
 *
 * Looks at a downloads folder (by default "<music folder>/Soulseek Downloads"),
 * groups the audio files into albums, and proposes where each album should
 * live in the library:
 *
 *   <music folder>/<Artist>/<Album (Year)>/<NN - Title>.<ext>
 *
 * Artist/album come from tags when possible, otherwise from folder and file
 * names; anything guessed is flagged for review. Nothing is moved until the
 * user applies a plan, and every applied import is journaled so the last
 * one can be undone.
 */

export const DEFAULT_SOURCE_NAME = "soulseek downloads";

// Sub-folders of the downloads folder that hold unfinished files.
const SKIP_DIRS = new Set(["downloading", "incomplete", "incompletes", "tmp", "temp"]);
const IMAGE_EXTS = new Set([".jpg", ".jpeg", ".png", ".webp", ".gif", ".bmp"]);
const COVER_NAMES = [/^cover$/i, /^folder$/i, /^front$/i, /^album(art)?/i];
const PREVIEW_MAX_BYTES = 1.5 * 1024 * 1024;
const VARIOUS = "Various Artists";

const HISTORY_FILE = () => path.join(app.getPath("userData"), "import-history.json");

/* ------------------------------------------------------------------------ */
/* Types shared with the renderer                                            */
/* ------------------------------------------------------------------------ */

export type Source = "tags" | "folder" | "filename" | "unknown";

export type ImportTrack = {
  source: string;
  disc: number | null;
  track: number | null;
  title: string;
  artist: string | null;
  ext: string;
  size: number;
  // Audio quality, used to choose between duplicate downloads
  codec: string | null;
  lossless: boolean;
  sampleRate: number | null;
  bitDepth: number | null;
  bitrate: number | null;
  duration: number | null;
  /** Download folder relative to the downloads root ("" = top level). */
  from: string;
};

/** The same track downloaded more than once (e.g. from different users). */
export type DuplicateGroup = {
  key: string;
  label: string; // "Track 5" / "Disc 2, track 5" / title
  options: string[]; // track sources, best quality first
  keep: string; // source chosen to import
  note?: string; // e.g. copies differ in length
};

export type ImportAlbum = {
  id: string;
  sourceFolders: string[];
  artist: string;
  album: string;
  year: number | null;
  artistSource: Source;
  albumSource: Source;
  needsReview: boolean;
  warnings: string[];
  /** All downloaded files for this album, including duplicate copies. */
  tracks: ImportTrack[];
  duplicates: DuplicateGroup[];
  images: string[];
  cover: string | null; // URL for preview (wora:// path or data URL)
  /** Where the cover will come from, for the preview. */
  coverSource: "folder" | "loose" | "embedded" | "online" | null;
};

/** Tracks that will actually be imported, given each duplicate group's pick. */
export const keptTracks = (a: Pick<ImportAlbum, "tracks" | "duplicates">) => {
  const discard = new Set(
    (a.duplicates || []).flatMap((d) => d.options.filter((o) => o !== d.keep)),
  );
  return a.tracks.filter((t) => !discard.has(t.source));
};

export type TargetPreview = {
  artistDir: string;
  albumDir: string;
  artistExists: boolean;
  albumExists: boolean;
  /** Set when new files copy an existing album folder's naming, e.g. "01. Title". */
  namingExample: string | null;
  files: { source: string; target: string; exists: boolean }[];
  conflicts: number;
};

export type ScanResult = {
  sourceRoot: string | null;
  albums: ImportAlbum[];
  skipped: string[]; // e.g. folders still downloading
  /** Download folders with no audio left, only .log/.cue/cover files. */
  leftovers: string[];
};

/* ------------------------------------------------------------------------ */
/* Name helpers                                                              */
/* ------------------------------------------------------------------------ */

/** Loose comparison key: case, punctuation, a leading "The" and years ignored. */
export const normalizeName = (s: string) =>
  s
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[([{]\s*\d{4}\s*[)\]}]/g, "") // (2014)
    .replace(/\s+-\s+\d{4}\s*$/, "") // " - 2014"
    .replace(/^\d{4}\s+-\s+/, "") // "2014 - "
    .replace(/^the\s+/, "")
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, "");

/**
 * Every comparison key an artist could be filed under, so these all match:
 *   "The Buried" / "Buried, The" / "Buried"
 *   "Bon Iver"   / "Iver, Bon"
 * Two names refer to the same artist if their key sets overlap.
 */
export const artistKeys = (name: string): Set<string> => {
  const keys = new Set<string>();
  const add = (s: string) => {
    const k = normalizeName(s);
    if (k) keys.add(k);
  };
  const base = name.trim();
  add(base);

  // Trailing article: "Buried, The" -> "The Buried"
  const article = base.match(/^(.+?),\s*(the|a|an)$/i);
  if (article) add(`${article[2]} ${article[1]}`);

  // Sort-name form: "Iver, Bon" -> "Bon Iver" (exactly one comma)
  const parts = base.split(",").map((p) => p.trim()).filter(Boolean);
  if (!article && parts.length === 2) add(`${parts[1]} ${parts[0]}`);

  return keys;
};

export const sameArtist = (a: string, b: string) => {
  const ka = artistKeys(a);
  for (const k of artistKeys(b)) if (ka.has(k)) return true;
  return false;
};

/** Make a string safe as a single path segment on macOS, Windows and Linux. */
export const sanitizeSegment = (s: string) => {
  let out = s
    .normalize("NFC")
    .replace(/[\u0000-\u001f]/g, "")
    .replace(/\s*:\s*/g, " - ")
    .replace(/[\\/]/g, "-")
    .replace(/[*?"<>|]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\.+/, "")
    .replace(/[. ]+$/, "");
  if (out.length > 150) out = out.slice(0, 150).trim();
  return out || "Unknown";
};

const pad = (n: number, width: number) => String(n).padStart(width, "0");

/**
 * How the files in an existing album folder are named, e.g.
 *   "01 - Title"            prefix "",  sep " - ", width 2
 *   "01. Title"             prefix "",  sep ". ",  width 2
 *   "Artist - Album - 01 Title"  prefix "Artist - Album - ", sep " "
 */
export type NamingStyle = {
  prefix: string;
  sep: string;
  width: number;
  /** Track numbers already present in the folder. */
  existingTracks: number[];
};

const NUMBER_TOKEN = /(?<!\d)(\d{1,3})(?!\d)/g;
const SEP_AFTER_NUMBER = /^(\s*[-._)]\s*|\s+)/;

export const detectNamingStyle = (stems: string[]): NamingStyle | null => {
  if (!stems.length) return null;

  // Every number in each name, with the text before it.
  const tokens = stems.map((stem) =>
    [...stem.matchAll(NUMBER_TOKEN)].map((m) => ({
      prefix: stem.slice(0, m.index),
      digits: m[1],
      rest: stem.slice(m.index! + m[1].length),
    })),
  );

  // The track number is the token whose preceding text is the same in every
  // file while its value changes from file to file ("Level 3 - 01 - ..."
  // has a constant "3" and a changing "01").
  const counts = tokens.map((t) => t.length);
  if (Math.min(...counts) === 0) return null;
  let chosen: number | null = null;
  for (let k = 0; k < Math.min(...counts); k++) {
    const prefixes = new Set(tokens.map((t) => t[k].prefix));
    const values = new Set(tokens.map((t) => +t[k].digits));
    if (prefixes.size === 1 && (values.size > 1 || stems.length === 1)) {
      chosen = k;
      if (values.size > 1) break;
    }
  }
  if (chosen == null) return null;

  const first = tokens[0][chosen];
  const seps = tokens.map((t) => t[chosen!].rest.match(SEP_AFTER_NUMBER)?.[1]);
  if (seps.some((x) => x == null)) return null;
  const sepCounts = new Map<string, number>();
  seps.forEach((x) => sepCounts.set(x!, (sepCounts.get(x!) || 0) + 1));
  const sep = [...sepCounts.entries()].sort((a, b) => b[1] - a[1])[0][0];

  // A single file only counts if its number looks like a track number.
  if (stems.length === 1 && !/^0\d/.test(first.digits) && first.prefix !== "") return null;

  return {
    prefix: first.prefix,
    sep,
    width: Math.max(...tokens.map((t) => t[chosen!].digits.length)),
    existingTracks: tokens.map((t) => +t[chosen!].digits),
  };
};

export const trackFileName = (
  t: ImportTrack,
  multiDisc: boolean,
  trackWidth: number,
  style?: NamingStyle | null,
) => {
  const title = sanitizeSegment(t.title);
  if (t.track == null) return `${title}${t.ext}`;
  if (style && !multiDisc) {
    return `${style.prefix}${pad(t.track, Math.max(style.width, trackWidth))}${style.sep}${title}${t.ext}`;
  }
  const num = multiDisc ? `${t.disc ?? 1}-${pad(t.track, trackWidth)}` : pad(t.track, trackWidth);
  return `${num} - ${title}${t.ext}`;
};

/** Naming style of the audio files already in `albumPath`, if consistent. */
const folderNamingStyle = async (albumPath: string) => {
  try {
    const stems = (await fs.promises.readdir(albumPath))
      .filter((n) => !n.startsWith(".") && AUDIO_EXTENSIONS.has(path.extname(n).toLowerCase()))
      .map((n) => path.parse(n).name);
    return detectNamingStyle(stems);
  } catch {
    return null;
  }
};

/* ------------------------------------------------------------------------ */
/* Guessing from folder / file names                                         */
/* ------------------------------------------------------------------------ */

// Release-noise like [FLAC], (24bit-96kHz), [WEB], {Deluxe Rip}
const NOISE =
  /\s*[[({][^\])}]*(flac|mp3|web|cd|vinyl|lossless|\d+\s*-?\s*bit|\d+(\.\d+)?\s*khz|24-\d+|16-\d+|320|v0|rip|log|cue)[^\])}]*[\])}]/gi;

type FolderGuess = { artist?: string; album?: string; year?: number };

export const guessFromFolder = (name: string): FolderGuess => {
  let s = name.replace(NOISE, "").replace(/_/g, " ").trim();
  let year: number | undefined;

  const take = (re: RegExp) => {
    const m = s.match(re);
    if (m) {
      year = parseInt(m[1], 10);
      s = s.replace(re, " ").replace(/\s+/g, " ").trim();
    }
  };
  take(/[([{]\s*((?:19|20)\d{2})\s*[)\]}]/); // (2011) / [2011]
  if (!year) take(/(?:^|\s-\s)((?:19|20)\d{2})(?:\s-\s|$)/); // " - 2011 - " / "2011 - "
  s = s.replace(/^[-\s]+|[-\s]+$/g, "");

  const parts = s.split(/\s+-\s+/).filter(Boolean);
  if (parts.length >= 2) return { artist: parts[0], album: parts.slice(1).join(" - "), year };
  return { album: s || undefined, year };
};

type FileGuess = { artist?: string; album?: string; track?: number; title?: string };

export const guessFromFilename = (fileName: string): FileGuess => {
  const base = path.parse(fileName).name.replace(/_/g, " ").trim();
  const parts = base.split(/\s+-\s+/);

  // Artist - Album - 01 - Title
  if (parts.length >= 4 && /^\d{1,3}$/.test(parts[2])) {
    return { artist: parts[0], album: parts[1], track: +parts[2], title: parts.slice(3).join(" - ") };
  }
  // 01 - Artist - Title
  if (parts.length >= 3 && /^\d{1,3}$/.test(parts[0])) {
    return { track: +parts[0], artist: parts[1], title: parts.slice(2).join(" - ") };
  }
  // Artist - 01 - Title
  if (parts.length >= 3 && /^\d{1,3}$/.test(parts[1])) {
    return { artist: parts[0], track: +parts[1], title: parts.slice(2).join(" - ") };
  }
  // 01 - Title / 01. Title / 01 Title / 1-01 Title
  const m = base.match(/^(?:\d-)?(\d{1,3})(?:\s*[-.)]\s*|\s+)(.+)$/);
  if (m) return { track: +m[1], title: m[2].trim() };
  return { title: base };
};

/* ------------------------------------------------------------------------ */
/* Scanning the downloads folder                                             */
/* ------------------------------------------------------------------------ */

export const findSourceRoot = async (musicFolder: string, override?: string | null) => {
  if (override) {
    return fs.existsSync(override) ? override : null;
  }
  if (!musicFolder || !fs.existsSync(musicFolder)) return null;
  const entries = await fs.promises.readdir(musicFolder, { withFileTypes: true });
  const hit = entries.find((e) => e.isDirectory() && e.name.toLowerCase() === DEFAULT_SOURCE_NAME);
  return hit ? path.join(musicFolder, hit.name) : null;
};

type RawFile = { path: string; dir: string; size: number };

// Partial files some clients leave next to finished ones.
const isPartialFile = (name: string) =>
  /^INCOMPLETE/i.test(name) || /\.(part|partial|tmp|crdownload)$/i.test(name);

const walkSource = async (root: string, skipped: string[]) => {
  const files: RawFile[] = [];
  const imagesByDir = new Map<string, string[]>();

  const walk = async (dir: string) => {
    let entries: fs.Dirent[];
    try {
      entries = await fs.promises.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (e.name.startsWith(".")) continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (SKIP_DIRS.has(e.name.toLowerCase())) {
          skipped.push(full);
          continue;
        }
        await walk(full);
      } else if (e.isFile()) {
        if (isPartialFile(e.name)) continue;
        const ext = path.extname(e.name).toLowerCase();
        if (AUDIO_EXTENSIONS.has(ext)) {
          const st = await fs.promises.stat(full);
          files.push({ path: full, dir, size: st.size });
        } else if (IMAGE_EXTS.has(ext)) {
          const list = imagesByDir.get(dir) || [];
          list.push(full);
          imagesByDir.set(dir, list);
        }
      }
    }
  };
  await walk(root);
  return { files, imagesByDir };
};

const pickCoverImage = (images: string[]) => {
  for (const re of COVER_NAMES) {
    const hit = images.find((p) => re.test(path.parse(p).name));
    if (hit) return hit;
  }
  return images.find((p) => !/back|inlay|cd|disc|tray/i.test(path.basename(p))) || images[0] || null;
};

/**
 * Whether the first folder level under the downloads root is a username.
 * True for the old Soulseek client ("complete/<user>/<folder>") and for
 * Nicotine+ when its "username subfolders" option is on.
 */
const detectUserFolders = (sourceRoot: string) => {
  try {
    const conf = fs.readFileSync(path.join(os.homedir(), ".config", "nicotine", "config"), "utf8");
    const dir = conf.match(/^downloaddir\s*=\s*(.+)$/m)?.[1]?.trim();
    const sub = conf.match(/^usernamesubfolders\s*=\s*(\w+)/m)?.[1];
    if (dir && path.resolve(dir.replace(/^~/, os.homedir())) === path.resolve(sourceRoot)) {
      return sub?.toLowerCase() === "true";
    }
  } catch {
    // Nicotine+ not installed or config unreadable
  }
  return false;
};

/**
 * Folder names to use for guessing, nearest first. Container folders and
 * username folders are never treated as artist or album names.
 */
const folderCandidates = (dir: string, root: string, userFolders: boolean) => {
  let rel = path.relative(root, dir).split(path.sep).filter(Boolean);
  if (rel[0] && /^(complete|completed|downloads|finished)$/i.test(rel[0])) {
    rel = rel.slice(2); // Soulseek: complete/<username>/...
  } else if (userFolders) {
    rel = rel.slice(1); // Nicotine+ username subfolders
  }
  return rel.reverse();
};

/* ------------------------------------------------------------------------ */
/* Quality ranking                                                           */
/* ------------------------------------------------------------------------ */

/** > 0 if `a` is a better copy than `b`. */
export const compareQuality = (a: ImportTrack, b: ImportTrack) => {
  const lossless = Number(a.lossless) - Number(b.lossless);
  if (lossless) return lossless;
  const depth = (a.bitDepth ?? 0) - (b.bitDepth ?? 0);
  if (depth) return depth;
  const rate = (a.sampleRate ?? 0) - (b.sampleRate ?? 0);
  if (rate) return rate;
  if (!a.lossless) {
    const br = (a.bitrate ?? 0) - (b.bitrate ?? 0);
    if (Math.abs(br) > 1000) return br;
  }
  // Same format: prefer the longer (not truncated) and then larger file.
  const dur = (a.duration ?? 0) - (b.duration ?? 0);
  if (Math.abs(dur) > 1) return dur;
  return a.size - b.size;
};

export const qualityLabel = (t: ImportTrack) => {
  const raw = t.codec || t.ext.replace(".", "").toUpperCase();
  const codec = /MPEG.*Layer\s*3/i.test(raw) ? "MP3" : /AAC|MPEG-4/i.test(raw) ? "AAC" : raw;
  if (t.lossless && t.sampleRate) {
    const khz = t.sampleRate / 1000;
    return `${codec} ${t.bitDepth ?? "?"}/${Number.isInteger(khz) ? khz : khz.toFixed(1)}`;
  }
  return t.bitrate ? `${codec} ${Math.round(t.bitrate / 1000)} kbps` : codec;
};

const fmtDuration = (s: number | null) =>
  s ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}` : "?";

/* ------------------------------------------------------------------------ */
/* Scan                                                                      */
/* ------------------------------------------------------------------------ */

type Parsed = RawFile & {
  tags: {
    artist?: string;
    albumArtist?: string;
    album?: string;
    year?: number;
    track?: number;
    disc?: number;
    title?: string;
  };
  format: {
    codec: string | null;
    lossless: boolean;
    sampleRate: number | null;
    bitDepth: number | null;
    bitrate: number | null;
    duration: number | null;
  };
  picture?: { data: Uint8Array; format: string };
  /** Has embedded art, even if it was too big to keep for the preview. */
  hasPicture?: boolean;
};

const finite = (n: unknown) => (typeof n === "number" && Number.isFinite(n) ? n : null);

/** Choose the artist spelling shared by most files, if they all agree. */
const consensusArtist = (names: string[]) => {
  const classes: { names: string[] }[] = [];
  for (const n of names) {
    const c = classes.find((cl) => sameArtist(cl.names[0], n));
    if (c) c.names.push(n);
    else classes.push({ names: [n] });
  }
  if (classes.length !== 1) return { name: null, distinct: classes.length };
  const counts = new Map<string, number>();
  for (const n of classes[0].names) counts.set(n, (counts.get(n) || 0) + 1);
  const name = [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
  return { name, distinct: 1 };
};

const buildAlbum = (
  list: Parsed[],
  sourceRoot: string,
  userFolders: boolean,
  imagesByDir: Map<string, string[]>,
): ImportAlbum => {
  const warnings: string[] = [];
  const dirs = [...new Set(list.map((p) => p.dir))];

  // Folder-name guesses from the nearest meaningful folder of any file.
  const guessDir = dirs.find((d) => folderCandidates(d, sourceRoot, userFolders).length) ?? dirs[0];
  const candidates = folderCandidates(guessDir, sourceRoot, userFolders);
  const folderGuess = candidates.length ? guessFromFolder(candidates[0]) : {};
  const parentGuess = candidates[1] ? guessFromFolder(candidates[1]) : {};

  const tracks: ImportTrack[] = list.map((p) => {
    const fg = guessFromFilename(path.basename(p.path));
    return {
      source: p.path,
      disc: p.tags.disc ?? null,
      track: p.tags.track ?? fg.track ?? null,
      title: p.tags.title || fg.title || path.parse(p.path).name,
      artist: p.tags.artist || fg.artist || null,
      ext: path.extname(p.path).toLowerCase(),
      size: p.size,
      ...p.format,
      from: path.relative(sourceRoot, p.dir),
    };
  });

  // Artist
  let artist = "";
  let artistSource: Source = "unknown";
  const albumArtists = consensusArtist(list.map((p) => p.tags.albumArtist).filter(Boolean) as string[]);
  const trackArtists = consensusArtist(list.map((p) => p.tags.artist).filter(Boolean) as string[]);
  if (albumArtists.name) {
    artist = albumArtists.name;
    artistSource = "tags";
  } else if (trackArtists.name) {
    artist = trackArtists.name;
    artistSource = "tags";
  } else if (trackArtists.distinct > 1) {
    artist = VARIOUS;
    artistSource = "tags";
    warnings.push("Tracks have different artists and no album artist tag, so this is filed under Various Artists.");
  } else {
    const fromFiles = consensusArtist(tracks.map((t) => t.artist).filter(Boolean) as string[]);
    if (folderGuess.artist) {
      artist = folderGuess.artist;
      artistSource = "folder";
    } else if (fromFiles.name) {
      artist = fromFiles.name;
      artistSource = "filename";
    } else if (parentGuess.album && !parentGuess.artist) {
      artist = parentGuess.album; // "<Artist>/<Album>" layout
      artistSource = "folder";
    }
  }

  // Album
  let album = "";
  let albumSource: Source = "unknown";
  const tagAlbums = list.map((p) => p.tags.album).filter(Boolean) as string[];
  if (tagAlbums.length) {
    const counts = new Map<string, number>();
    tagAlbums.forEach((a) => counts.set(a, (counts.get(a) || 0) + 1));
    album = [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
    albumSource = "tags";
  } else if (folderGuess.album) {
    album = folderGuess.album;
    albumSource = "folder";
  } else {
    const fromFiles = new Set(list.map((p) => guessFromFilename(path.basename(p.path)).album).filter(Boolean));
    if (fromFiles.size === 1) {
      album = [...fromFiles][0]!;
      albumSource = "filename";
    }
  }

  const tagYears = list.map((p) => p.tags.year).filter(Boolean) as number[];
  const year = tagYears.length ? Math.min(...tagYears) : folderGuess.year ?? parentGuess.year ?? null;

  tracks.sort(
    (a, b) =>
      (a.disc ?? 1) - (b.disc ?? 1) ||
      (a.track ?? 9999) - (b.track ?? 9999) ||
      compareQuality(b, a) ||
      a.source.localeCompare(b.source),
  );

  // Duplicate copies of the same track: keep the best quality one.
  const multiDisc = new Set(tracks.map((t) => t.disc ?? 1)).size > 1;
  const byKey = new Map<string, ImportTrack[]>();
  for (const t of tracks) {
    const key = t.track != null ? `${t.disc ?? 1}:${t.track}` : `t:${normalizeName(t.title)}`;
    byKey.set(key, [...(byKey.get(key) || []), t]);
  }
  const duplicates: DuplicateGroup[] = [];
  for (const [key, copies] of byKey) {
    if (copies.length < 2) continue;
    const ranked = [...copies].sort((a, b) => compareQuality(b, a));
    const durations = ranked.map((c) => c.duration ?? 0).filter(Boolean);
    const spread = durations.length ? Math.max(...durations) - Math.min(...durations) : 0;
    const t = ranked[0];
    duplicates.push({
      key,
      label:
        t.track != null
          ? `${multiDisc ? `Disc ${t.disc ?? 1}, track` : "Track"} ${t.track}: ${t.title}`
          : t.title,
      options: ranked.map((c) => c.source),
      keep: ranked[0].source,
      note:
        spread > 2
          ? `Copies differ in length (${ranked.map((c) => fmtDuration(c.duration)).join(" vs ")}). Check they're the same recording.`
          : undefined,
    });
  }

  // Missing track numbers (album may still be downloading)
  const noNumber = [...byKey.keys()].filter((k) => k.startsWith("t:")).length;
  if (noNumber) warnings.push(`${noNumber} track(s) have no track number.`);
  const byDisc = new Map<number, Set<number>>();
  for (const t of tracks) {
    if (t.track == null) continue;
    const d = t.disc ?? 1;
    byDisc.set(d, (byDisc.get(d) || new Set()).add(t.track));
  }
  for (const [disc, nums] of byDisc) {
    const max = Math.max(...nums);
    const missing = [];
    for (let i = 1; i <= max; i++) if (!nums.has(i)) missing.push(i);
    if (missing.length) {
      warnings.push(
        `Missing track${missing.length > 1 ? "s" : ""} ${missing.join(", ")}${byDisc.size > 1 ? ` on disc ${disc}` : ""}. The album may still be downloading.`,
      );
    }
  }

  if (!artist) warnings.push("Couldn't work out the artist. Please enter it.");
  if (!album) warnings.push("Couldn't work out the album. Please enter it.");
  const guessed = artistSource !== "tags" || albumSource !== "tags";
  if (artist && album && guessed) {
    warnings.push("Artist/album were guessed from folder or file names. Please check them.");
  }

  // Cover preview: a folder image if present, else embedded art.
  const images = dirs.flatMap((d) => (d === sourceRoot ? [] : imagesByDir.get(d) || []));
  const coverImage = pickCoverImage(images);
  let cover: string | null = null;
  let coverSource: ImportAlbum["coverSource"] = null;
  if (coverImage) {
    cover = `wora://${encodeURIComponent(coverImage)}`;
    coverSource = "folder";
  } else {
    const withPic = list.find((p) => p.picture);
    if (withPic?.picture) {
      cover = `data:${withPic.picture.format || "image/jpeg"};base64,${Buffer.from(withPic.picture.data).toString("base64")}`;
    }
    if (list.some((p) => p.hasPicture)) coverSource = "embedded";
  }

  return {
    id: crypto
      .createHash("sha1")
      .update(list.map((p) => p.path).sort().join("\n"))
      .digest("hex")
      .slice(0, 12),
    sourceFolders: dirs,
    artist,
    album,
    year,
    artistSource,
    albumSource,
    needsReview: !artist || !album || guessed,
    warnings,
    tracks,
    duplicates,
    images,
    cover,
    coverSource,
  };
};

/**
 * Nicotine+ saves single-folder downloads' files loose at the top of the
 * downloads folder, cover.jpg included. With several loose albums there the
 * image can't simply be assumed to belong to any of them, so give it to an
 * album only when that's unambiguous:
 *   - its file name contains the album's name (e.g. "Sunbather.jpg"), or
 *   - it's named like a cover (cover/folder/front) and exactly one loose
 *     album has no art of its own.
 */
const assignLooseImages = (albums: ImportAlbum[], sourceRoot: string, looseImages: string[]) => {
  const loose = albums.filter((a) => a.sourceFolders.includes(sourceRoot));
  if (!loose.length || !looseImages.length) return;
  const claimed = new Set<string>();

  const give = (a: ImportAlbum, img: string) => {
    claimed.add(img);
    a.images = [...a.images, img];
    if (a.coverSource !== "folder") {
      a.cover = `wora://${encodeURIComponent(img)}`;
      a.coverSource = "loose";
    }
  };

  for (const img of looseImages) {
    const name = normalizeName(path.parse(img).name);
    const hits = loose.filter((a) => a.album && name.includes(normalizeName(a.album)));
    if (hits.length === 1) give(hits[0], img);
  }

  const coverNamed = looseImages.filter((img) => !claimed.has(img) && COVER_NAMES.some((re) => re.test(path.parse(img).name)));
  const needArt = loose.filter((a) => !a.coverSource);
  if (coverNamed.length === 1 && needArt.length === 1) give(needArt[0], coverNamed[0]);
};

/** Top-most folders under the downloads root that hold only leftovers. */
const findLeftoverFolders = async (root: string, skipped: string[]) => {
  const found: string[] = [];
  const skip = new Set(skipped.map((p) => path.resolve(p)));
  const visit = async (dir: string) => {
    let entries: fs.Dirent[];
    try {
      entries = await fs.promises.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (!e.isDirectory() || e.name.startsWith(".")) continue;
      const full = path.join(dir, e.name);
      if (skip.has(path.resolve(full)) || SKIP_DIRS.has(e.name.toLowerCase())) continue;
      const contents = (await fs.promises.readdir(full)).filter((n) => n !== ".DS_Store");
      if (contents.length && (await onlyLeftovers(full))) found.push(full);
      else await visit(full);
    }
  };
  await visit(root);
  return found;
};

/** Move leftover-only download folders to the Trash. */
export const trashLeftovers = async (sourceRoot: string, folders: string[]) => {
  let trashed = 0;
  for (const dir of folders) {
    if (!isInside(dir, sourceRoot) || !fs.existsSync(dir) || !(await onlyLeftovers(dir))) continue;
    try {
      await shell.trashItem(dir);
      trashed++;
      await pruneEmptyDirs(path.dirname(dir), sourceRoot, []);
    } catch {
      // leave it
    }
  }
  return trashed;
};

export const scanDownloads = async (sourceRoot: string | null): Promise<ScanResult> => {
  const skipped: string[] = [];
  if (!sourceRoot) return { sourceRoot, albums: [], skipped, leftovers: [] };

  const userFolders = detectUserFolders(sourceRoot);
  const { files, imagesByDir } = await walkSource(sourceRoot, skipped);

  const parsed: Parsed[] = [];
  for (const f of files) {
    try {
      const { common, format } = await parseFile(f.path, {
        duration: true,
        skipCovers: false,
        skipPostHeaders: true,
      });
      const pic = common.picture?.[0];
      parsed.push({
        ...f,
        tags: {
          artist: common.artist?.trim() || undefined,
          albumArtist: common.albumArtist?.trim() || undefined,
          album: common.album?.trim() || undefined,
          year: common.year || undefined,
          track: common.trackNumber ?? undefined,
          disc: common.discNumber ?? undefined,
          title: common.title?.trim() || undefined,
        },
        format: {
          codec: format.codec || format.container || null,
          lossless: !!format.lossless,
          sampleRate: finite(format.sampleRate),
          bitDepth: finite(format.bitsPerSample),
          bitrate: finite(format.bitrate),
          duration: finite(format.duration),
        },
        picture: pic && pic.data.length <= PREVIEW_MAX_BYTES ? { data: pic.data, format: pic.format } : undefined,
        hasPicture: !!pic,
      });
    } catch {
      parsed.push({
        ...f,
        tags: {},
        format: { codec: null, lossless: false, sampleRate: null, bitDepth: null, bitrate: null, duration: null },
      });
    }
  }

  // 1. Group tagged files by (artist, album); untagged files by folder.
  const groups = new Map<string, Parsed[]>();
  for (const p of parsed) {
    const artist = p.tags.albumArtist || p.tags.artist;
    const key =
      p.tags.album && artist
        ? `tag:${[...artistKeys(artist)].sort()[0]}|${normalizeName(p.tags.album)}`
        : `dir:${p.dir}`;
    groups.set(key, [...(groups.get(key) || []), p]);
  }

  // 2. Merge groups that turn out to be the same album: the same release
  //    downloaded from different users, a missing track fetched separately
  //    (Nicotine+ saves single files at the top level), or artist names
  //    spelled differently ("Iver, Bon" vs "Bon Iver").
  let clusters = [...groups.values()].map((list) => ({
    list,
    album: buildAlbum(list, sourceRoot, userFolders, imagesByDir),
  }));
  let merged = true;
  while (merged) {
    merged = false;
    outer: for (let i = 0; i < clusters.length; i++) {
      for (let j = i + 1; j < clusters.length; j++) {
        const a = clusters[i].album;
        const b = clusters[j].album;
        if (
          a.artist &&
          b.artist &&
          a.album &&
          b.album &&
          normalizeName(a.album) === normalizeName(b.album) &&
          sameArtist(a.artist, b.artist)
        ) {
          const list = [...clusters[i].list, ...clusters[j].list];
          clusters[i] = { list, album: buildAlbum(list, sourceRoot, userFolders, imagesByDir) };
          clusters.splice(j, 1);
          merged = true;
          break outer;
        }
      }
    }
  }

  const albums = clusters.map((c) => c.album);
  assignLooseImages(albums, sourceRoot, imagesByDir.get(sourceRoot) || []);
  for (const a of albums) if (!a.coverSource) a.coverSource = "online";
  albums.sort((a, b) => a.artist.localeCompare(b.artist) || a.album.localeCompare(b.album));
  return { sourceRoot, albums, skipped, leftovers: await findLeftoverFolders(sourceRoot, skipped) };
};

/* ------------------------------------------------------------------------ */
/* Working out destinations                                                  */
/* ------------------------------------------------------------------------ */

const findExistingDir = async (
  parent: string,
  matches: (dirName: string) => boolean,
  ignore?: string,
) => {
  try {
    const entries = await fs.promises.readdir(parent, { withFileTypes: true });
    const hit = entries.find(
      (e) =>
        (e.isDirectory() || e.isSymbolicLink()) &&
        !e.name.startsWith(".") &&
        e.name.toLowerCase() !== ignore &&
        matches(e.name),
    );
    return hit?.name ?? null;
  } catch {
    return null;
  }
};

/** Name of an existing artist folder in the library that matches `artist`, if any. */
export const findArtistDir = (musicFolder: string, artist: string) =>
  findExistingDir(musicFolder, (dir) => sameArtist(dir, artist), DEFAULT_SOURCE_NAME);

export const previewTarget = async (
  musicFolder: string,
  a: Pick<ImportAlbum, "artist" | "album" | "year" | "tracks">,
): Promise<TargetPreview> => {
  // Always file into an existing artist folder when there is one, even if it
  // is spelled differently: "Protest The Hero" for a "Protest the Hero" tag,
  // "Iver, Bon" for "Bon Iver", "Buried, The" for "The Buried".
  const existingArtist = await findArtistDir(musicFolder, a.artist);
  const artistDir = existingArtist ?? sanitizeSegment(a.artist);
  const artistPath = path.join(musicFolder, artistDir);

  const albumKey = normalizeName(a.album);
  const existingAlbum = existingArtist
    ? await findExistingDir(artistPath, (dir) => normalizeName(dir) === albumKey)
    : null;
  const albumDir = existingAlbum ?? sanitizeSegment(a.year ? `${a.album} (${a.year})` : a.album);
  const albumPath = path.join(artistPath, albumDir);

  const multiDisc = new Set(a.tracks.map((t) => t.disc ?? 1)).size > 1;
  const width = Math.max(2, String(Math.max(0, ...a.tracks.map((t) => t.track ?? 0))).length);

  // Adding to an album that's already in the library: name the new files
  // the way the files already there are named.
  const style = existingAlbum && !multiDisc ? await folderNamingStyle(albumPath) : null;
  const existingTracks = new Set(style?.existingTracks ?? []);

  const used = new Set<string>();
  const files = a.tracks.map((t) => {
    let name = trackFileName(t, multiDisc, width, style);
    // Avoid two tracks in this import mapping to the same file name.
    if (used.has(name.toLowerCase())) {
      const { name: stem, ext } = path.parse(name);
      let i = 2;
      while (used.has(`${stem} (${i})${ext}`.toLowerCase())) i++;
      name = `${stem} (${i})${ext}`;
    }
    used.add(name.toLowerCase());
    const target = path.join(albumPath, name);
    // Also counts as present if the album already has this track number
    // under a different title spelling.
    const exists = fs.existsSync(target) || (t.track != null && existingTracks.has(t.track));
    return { source: t.source, target, exists };
  });

  return {
    artistDir,
    albumDir,
    artistExists: !!existingArtist,
    albumExists: !!existingAlbum,
    namingExample: style ? `${style.prefix}${pad(1, style.width)}${style.sep}Title` : null,
    files,
    conflicts: files.filter((f) => f.exists).length,
  };
};

/* ------------------------------------------------------------------------ */
/* Applying and undoing                                                      */
/* ------------------------------------------------------------------------ */

type Move = { from: string; to: string };

type HistoryAlbum = {
  artist: string;
  album: string;
  year?: number | null;
  folder?: string; // absolute album folder in the library
  sources?: string[]; // absolute download folders the files came from
  files?: number; // audio files moved
  skipped?: number;
  artistFolderExisted?: boolean;
  albumFolderExisted?: boolean;
  duplicatesTrashed?: number;
};

type HistoryEntry = {
  id: string;
  at: string;
  albums: HistoryAlbum[];
  moves: Move[];
  createdDirs: string[];
  removedDirs: string[];
  /** Lower-quality duplicates and leftover download folders sent to the Trash. */
  trashed?: string[];
  undoneAt?: string;
};

const HISTORY_LIMIT = 200;

const readHistory = (): HistoryEntry[] => {
  try {
    return JSON.parse(fs.readFileSync(HISTORY_FILE(), "utf8"));
  } catch {
    return [];
  }
};

const writeHistory = (h: HistoryEntry[]) => {
  fs.writeFileSync(HISTORY_FILE(), JSON.stringify(h.slice(-HISTORY_LIMIT), null, 1));
};

export const isInside = (child: string, parent: string) => {
  const rel = path.relative(parent, child);
  return !!rel && !rel.startsWith("..") && !path.isAbsolute(rel);
};

/** rename(), falling back to copy + verify + delete across volumes. */
const moveFile = async (from: string, to: string) => {
  try {
    await fs.promises.rename(from, to);
  } catch (err: any) {
    if (err?.code !== "EXDEV") throw err;
    await fs.promises.copyFile(from, to, fs.constants.COPYFILE_EXCL);
    const [a, b] = await Promise.all([fs.promises.stat(from), fs.promises.stat(to)]);
    if (a.size !== b.size) {
      await fs.promises.unlink(to).catch(() => undefined);
      throw new Error(`Copy of ${from} was incomplete`);
    }
    await fs.promises.unlink(from);
  }
};

const mkdirTracked = async (dir: string, created: string[]) => {
  const missing: string[] = [];
  let cur = dir;
  while (!fs.existsSync(cur)) {
    missing.unshift(cur);
    cur = path.dirname(cur);
  }
  await fs.promises.mkdir(dir, { recursive: true });
  created.push(...missing);
};

/** Remove now-empty folders (ignoring .DS_Store) from `dir` up to, not including, `stopAt`. */
const pruneEmptyDirs = async (dir: string, stopAt: string, removed: string[]) => {
  let cur = dir;
  while (isInside(cur, stopAt)) {
    let entries: string[];
    try {
      entries = await fs.promises.readdir(cur);
    } catch {
      return;
    }
    if (entries.some((e) => e !== ".DS_Store")) return;
    await fs.promises.rm(path.join(cur, ".DS_Store"), { force: true });
    await fs.promises.rmdir(cur).catch(() => undefined);
    if (fs.existsSync(cur)) return;
    removed.push(cur);
    cur = path.dirname(cur);
  }
};

export type ApplyAlbum = Pick<ImportAlbum, "id" | "artist" | "album" | "year" | "tracks" | "images"> & {
  duplicates?: Pick<DuplicateGroup, "options" | "keep">[];
};

// Files a finished download folder may still hold once its audio is gone.
const LEFTOVER_EXTS = new Set([
  ".log", ".cue", ".m3u", ".m3u8", ".nfo", ".txt", ".sfv", ".md5", ".ffp", ".accurip",
  ".pdf", ".url", ".db", ".ini", ...IMAGE_EXTS,
]);

/** True if `dir` holds no audio and only leftover files (recursively). */
const onlyLeftovers = async (dir: string): Promise<boolean> => {
  let entries: fs.Dirent[];
  try {
    entries = await fs.promises.readdir(dir, { withFileTypes: true });
  } catch {
    return false;
  }
  for (const e of entries) {
    if (e.name === ".DS_Store") continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (!(await onlyLeftovers(full))) return false;
    } else if (!LEFTOVER_EXTS.has(path.extname(e.name).toLowerCase())) {
      return false;
    }
  }
  return true;
};

export type ApplyResult = {
  trashed: number;
  importId: string | null;
  moved: number;
  skipped: { source: string; reason: string }[];
  albums: { artist: string; album: string; folder: string }[];
};

export const applyImport = async (
  musicFolder: string,
  sourceRoot: string,
  albums: ApplyAlbum[],
): Promise<ApplyResult> => {
  const entry: HistoryEntry = {
    id: crypto.randomUUID(),
    at: new Date().toISOString(),
    albums: [],
    moves: [],
    createdDirs: [],
    removedDirs: [],
    trashed: [],
  };
  const skipped: ApplyResult["skipped"] = [];
  const done: ApplyResult["albums"] = [];
  const touchedSourceDirs = new Set<string>();

  for (const a of albums) {
    const artist = a.artist?.trim();
    const album = a.album?.trim();
    if (!artist || !album) {
      a.tracks.forEach((t) => skipped.push({ source: t.source, reason: "Missing artist or album" }));
      continue;
    }

    const tracks = keptTracks({ tracks: a.tracks, duplicates: (a.duplicates || []) as DuplicateGroup[] });
    const plan = await previewTarget(musicFolder, { ...a, artist, album, tracks });
    const albumPath = path.join(musicFolder, plan.artistDir, plan.albumDir);
    if (!isInside(albumPath, musicFolder) || isInside(albumPath, sourceRoot)) {
      a.tracks.forEach((t) => skipped.push({ source: t.source, reason: "Destination outside the library" }));
      continue;
    }

    await mkdirTracked(albumPath, entry.createdDirs);

    const movesBefore = entry.moves.length;
    const skippedBefore = skipped.length;
    const sources = new Set<string>();

    for (const f of plan.files) {
      // Only ever move files that are inside the downloads folder.
      if (!isInside(f.source, sourceRoot) || !fs.existsSync(f.source)) {
        skipped.push({ source: f.source, reason: "Source file not found" });
        continue;
      }
      if (f.exists || fs.existsSync(f.target)) {
        skipped.push({ source: f.source, reason: `Already in the album: ${path.relative(musicFolder, f.target)}` });
        continue;
      }
      try {
        await moveFile(f.source, f.target);
        entry.moves.push({ from: f.source, to: f.target });
        touchedSourceDirs.add(path.dirname(f.source));
        sources.add(path.dirname(f.source));
      } catch (err: any) {
        skipped.push({ source: f.source, reason: err?.message || "Move failed" });
      }
    }

    // Bring the cover image along as cover.<ext> if the album has none yet.
    const cover = pickCoverImage(a.images || []);
    if (cover && isInside(cover, sourceRoot) && fs.existsSync(cover)) {
      const hasCover = (await fs.promises.readdir(albumPath)).some(
        (n) => IMAGE_EXTS.has(path.extname(n).toLowerCase()) && /^(cover|folder|front)$/i.test(path.parse(n).name),
      );
      if (!hasCover) {
        const to = path.join(albumPath, `cover${path.extname(cover).toLowerCase()}`);
        try {
          await moveFile(cover, to);
          entry.moves.push({ from: cover, to });
          touchedSourceDirs.add(path.dirname(cover));
        } catch {
          // non-critical
        }
      }
    }

    // Send the losing copies of duplicated tracks to the Trash, but only
    // when the chosen copy actually made it into the library.
    const movedSources = new Set(entry.moves.slice(movesBefore).map((m) => m.from));
    let duplicatesTrashed = 0;
    for (const group of a.duplicates || []) {
      if (!movedSources.has(group.keep)) continue;
      for (const other of group.options) {
        if (other === group.keep || !isInside(other, sourceRoot) || !fs.existsSync(other)) continue;
        try {
          await shell.trashItem(other);
          entry.trashed!.push(other);
          touchedSourceDirs.add(path.dirname(other));
          duplicatesTrashed++;
        } catch (err: any) {
          skipped.push({ source: other, reason: `Couldn't move duplicate to Trash: ${err?.message}` });
        }
      }
    }

    const filesMoved = entry.moves
      .slice(movesBefore)
      .filter((m) => AUDIO_EXTENSIONS.has(path.extname(m.to).toLowerCase())).length;
    entry.albums.push({
      artist,
      album,
      year: a.year ?? null,
      folder: albumPath,
      sources: [...sources],
      files: filesMoved,
      skipped: skipped.length - skippedBefore,
      artistFolderExisted: plan.artistExists,
      albumFolderExisted: plan.albumExists,
      duplicatesTrashed,
    });
    done.push({ artist, album, folder: path.relative(musicFolder, albumPath) });
  }

  for (const dir of touchedSourceDirs) {
    await pruneEmptyDirs(dir, sourceRoot, entry.removedDirs);
  }

  // Download folders now holding nothing but .log/.cue/cover leftovers go to
  // the Trash too, so finished downloads don't pile up.
  for (const dir of touchedSourceDirs) {
    if (!fs.existsSync(dir) || !isInside(dir, sourceRoot)) continue;
    if (await onlyLeftovers(dir)) {
      try {
        await shell.trashItem(dir);
        entry.trashed!.push(dir);
        await pruneEmptyDirs(path.dirname(dir), sourceRoot, entry.removedDirs);
      } catch {
        // leave it
      }
    }
  }

  if (entry.moves.length) {
    const history = readHistory();
    history.push(entry);
    writeHistory(history);
  }

  return {
    trashed: entry.trashed!.length,
    importId: entry.moves.length ? entry.id : null,
    moved: entry.moves.filter((m) => AUDIO_EXTENSIONS.has(path.extname(m.to).toLowerCase())).length,
    skipped,
    albums: done,
  };
};

const lastActiveIndex = (h: HistoryEntry[]) => {
  for (let i = h.length - 1; i >= 0; i--) if (!h[i].undoneAt) return i;
  return -1;
};

export const lastImport = () => {
  const h = readHistory();
  const i = lastActiveIndex(h);
  if (i < 0) return null;
  const last = h[i];
  return { id: last.id, at: last.at, albums: last.albums.map(({ artist, album }) => ({ artist, album })), files: last.moves.length };
};

export type HistoryItem = HistoryAlbum & {
  importId: string;
  at: string;
  undone: boolean;
  folderExists: boolean;
};

/** Albums from recent imports, newest first. */
export const importHistory = (limit = 10): HistoryItem[] => {
  const items: HistoryItem[] = [];
  for (const entry of [...readHistory()].reverse()) {
    // Entries written before per-album details existed: recover each album's
    // folder from the order its files were moved in.
    const legacyFolders = [...new Set(
      entry.moves
        .filter((m) => AUDIO_EXTENSIONS.has(path.extname(m.to).toLowerCase()))
        .map((m) => path.dirname(m.to)),
    )];
    entry.albums.forEach((a, i) => {
      const folder = a.folder ?? legacyFolders[i];
      const legacySources = folder
        ? [...new Set(entry.moves.filter((m) => path.dirname(m.to) === folder).map((m) => path.dirname(m.from)))]
        : [];
      items.push({
        ...a,
        folder,
        sources: a.sources ?? legacySources,
        files:
          a.files ??
          entry.moves.filter(
            (m) => path.dirname(m.to) === folder && AUDIO_EXTENSIONS.has(path.extname(m.to).toLowerCase()),
          ).length,
        importId: entry.id,
        at: entry.at,
        undone: !!entry.undoneAt,
        folderExists: !!folder && fs.existsSync(folder),
      });
    });
  }
  return items.slice(0, limit);
};

/** Move the files of the most recent import back to where they came from. */
export const undoLastImport = async () => {
  const history = readHistory();
  const index = lastActiveIndex(history);
  if (index < 0) return { restored: 0, failed: [] as string[], inTrash: 0 };
  const entry = history[index];

  const failed: string[] = [];
  let restored = 0;
  for (const m of [...entry.moves].reverse()) {
    try {
      if (!fs.existsSync(m.to)) throw new Error("missing");
      if (fs.existsSync(m.from)) throw new Error("original location is occupied");
      await fs.promises.mkdir(path.dirname(m.from), { recursive: true });
      await moveFile(m.to, m.from);
      restored++;
    } catch (err: any) {
      failed.push(`${m.to}: ${err?.message}`);
    }
  }

  // Remove album/artist folders this import created, if now empty.
  for (const dir of [...entry.createdDirs].reverse()) {
    try {
      const rest = (await fs.promises.readdir(dir)).filter((n) => n !== ".DS_Store");
      if (!rest.length) await fs.promises.rm(dir, { recursive: true, force: true });
    } catch {
      // already gone
    }
  }

  if (failed.length) {
    // Keep what couldn't be restored so the user can retry.
    history[index] = { ...entry, moves: entry.moves.filter((m) => fs.existsSync(m.to)) };
  } else {
    history[index] = { ...entry, undoneAt: new Date().toISOString() };
  }
  writeHistory(history);
  // Trashed duplicates/leftovers aren't restored automatically; they can be
  // put back from the Trash.
  return { restored, failed, inTrash: entry.trashed?.length ?? 0 };
};
