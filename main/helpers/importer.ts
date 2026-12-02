import fs from "fs";
import path from "path";
import crypto from "crypto";
import { app } from "electron";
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
  tracks: ImportTrack[];
  images: string[];
  cover: string | null; // URL for preview (wora:// path or data URL)
};

export type TargetPreview = {
  artistDir: string;
  albumDir: string;
  artistExists: boolean;
  albumExists: boolean;
  files: { source: string; target: string; exists: boolean }[];
  conflicts: number;
};

export type ScanResult = {
  sourceRoot: string | null;
  albums: ImportAlbum[];
  skipped: string[]; // e.g. folders still downloading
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

export const trackFileName = (t: ImportTrack, multiDisc: boolean, trackWidth: number) => {
  const title = sanitizeSegment(t.title);
  if (t.track == null) return `${title}${t.ext}`;
  const num = multiDisc ? `${t.disc ?? 1}-${pad(t.track, trackWidth)}` : pad(t.track, trackWidth);
  return `${num} - ${title}${t.ext}`;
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
 * Folder names to use for guessing: the file's own folder, plus its parent
 * unless the parent is directly under the source root. Soulseek puts
 * downloads in "<root>/complete/<username>/<folder>", so the level right
 * below "complete" is a username, never an artist.
 */
const folderCandidates = (dir: string, root: string) => {
  const rel = path.relative(root, dir).split(path.sep).filter(Boolean);
  const isSoulseekLayout = rel[0]?.toLowerCase() === "complete";
  const meaningful = rel.slice(isSoulseekLayout ? 2 : 0);
  return meaningful.reverse(); // nearest first
};

export const scanDownloads = async (sourceRoot: string | null): Promise<ScanResult> => {
  const skipped: string[] = [];
  if (!sourceRoot) return { sourceRoot, albums: [], skipped };

  const { files, imagesByDir } = await walkSource(sourceRoot, skipped);

  type Parsed = RawFile & {
    tags: { artist?: string; albumArtist?: string; album?: string; year?: number; track?: number; disc?: number; title?: string };
    picture?: { data: Uint8Array; format: string };
  };

  const parsed: Parsed[] = [];
  for (const f of files) {
    try {
      const { common } = await parseFile(f.path, { duration: false, skipCovers: false, skipPostHeaders: true });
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
        picture: pic && pic.data.length <= PREVIEW_MAX_BYTES ? { data: pic.data, format: pic.format } : undefined,
      });
    } catch {
      parsed.push({ ...f, tags: {} });
    }
  }

  // Group: tagged files by (album artist, album) so an album split across
  // several download folders comes together; untagged files by folder.
  const groups = new Map<string, Parsed[]>();
  for (const p of parsed) {
    const artist = p.tags.albumArtist || p.tags.artist;
    const key =
      p.tags.album && artist
        ? `tag:${normalizeName(artist)}|${normalizeName(p.tags.album)}`
        : `dir:${p.dir}`;
    const list = groups.get(key) || [];
    list.push(p);
    groups.set(key, list);
  }

  const albums: ImportAlbum[] = [];
  for (const [key, list] of groups) {
    const warnings: string[] = [];
    const dirs = [...new Set(list.map((p) => p.dir))];
    const tagged = key.startsWith("tag:");

    // Folder-name guess from the nearest meaningful folder.
    const candidates = folderCandidates(dirs[0], sourceRoot);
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
      };
    });

    // Artist
    let artist = "";
    let artistSource: Source = "unknown";
    const tagAlbumArtists = new Set(list.map((p) => p.tags.albumArtist).filter(Boolean));
    const tagArtists = new Set(list.map((p) => p.tags.artist).filter(Boolean));
    if (tagAlbumArtists.size === 1) {
      artist = [...tagAlbumArtists][0]!;
      artistSource = "tags";
    } else if (tagArtists.size === 1) {
      artist = [...tagArtists][0]!;
      artistSource = "tags";
    } else if (tagArtists.size > 1) {
      artist = VARIOUS;
      artistSource = "tags";
      warnings.push("Tracks have different artists and no album artist tag, so this is filed under Various Artists.");
    } else {
      const fromFiles = new Set(tracks.map((t) => t.artist).filter(Boolean));
      if (folderGuess.artist) {
        artist = folderGuess.artist;
        artistSource = "folder";
      } else if (fromFiles.size === 1) {
        artist = [...fromFiles][0]!;
        artistSource = "filename";
      } else if (parentGuess.album && !parentGuess.artist) {
        // "<Artist>/<Album>" layout inside the downloads folder
        artist = parentGuess.album;
        artistSource = "folder";
      }
    }

    // Album
    let album = "";
    let albumSource: Source = "unknown";
    const tagAlbums = new Set(list.map((p) => p.tags.album).filter(Boolean));
    if (tagAlbums.size >= 1) {
      album = [...tagAlbums][0]!;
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

    // Year
    const tagYears = list.map((p) => p.tags.year).filter(Boolean) as number[];
    const year = tagYears.length ? Math.min(...tagYears) : folderGuess.year ?? parentGuess.year ?? null;

    // Track sanity checks
    tracks.sort(
      (a, b) =>
        (a.disc ?? 1) - (b.disc ?? 1) ||
        (a.track ?? 9999) - (b.track ?? 9999) ||
        a.source.localeCompare(b.source),
    );
    const noNumber = tracks.filter((t) => t.track == null).length;
    if (noNumber) warnings.push(`${noNumber} track(s) have no track number.`);

    const byDisc = new Map<number, number[]>();
    for (const t of tracks) {
      if (t.track == null) continue;
      const d = t.disc ?? 1;
      byDisc.set(d, [...(byDisc.get(d) || []), t.track]);
    }
    for (const [disc, nums] of byDisc) {
      const seen = new Set<number>();
      const dupes = nums.filter((n) => (seen.has(n) ? true : (seen.add(n), false)));
      if (dupes.length) warnings.push(`Duplicate track number(s) ${[...new Set(dupes)].join(", ")}${byDisc.size > 1 ? ` on disc ${disc}` : ""}.`);
      const max = Math.max(...nums);
      const missing = [];
      for (let i = 1; i <= max; i++) if (!seen.has(i)) missing.push(i);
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
    const images = dirs.flatMap((d) => imagesByDir.get(d) || []);
    const coverImage = pickCoverImage(images);
    let cover: string | null = null;
    if (coverImage) {
      cover = `wora://${encodeURIComponent(coverImage)}`;
    } else {
      const withPic = list.find((p) => p.picture);
      if (withPic?.picture) {
        cover = `data:${withPic.picture.format || "image/jpeg"};base64,${Buffer.from(withPic.picture.data).toString("base64")}`;
      }
    }

    albums.push({
      id: crypto.createHash("sha1").update(key).digest("hex").slice(0, 12),
      sourceFolders: dirs,
      artist,
      album,
      year,
      artistSource,
      albumSource,
      needsReview: !artist || !album || guessed,
      warnings,
      tracks,
      images,
      cover,
    });
  }

  albums.sort((a, b) => a.artist.localeCompare(b.artist) || a.album.localeCompare(b.album));
  return { sourceRoot, albums, skipped };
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

  const used = new Set<string>();
  const files = a.tracks.map((t) => {
    let name = trackFileName(t, multiDisc, width);
    // Avoid two tracks in this import mapping to the same file name.
    if (used.has(name.toLowerCase())) {
      const { name: stem, ext } = path.parse(name);
      let i = 2;
      while (used.has(`${stem} (${i})${ext}`.toLowerCase())) i++;
      name = `${stem} (${i})${ext}`;
    }
    used.add(name.toLowerCase());
    const target = path.join(albumPath, name);
    return { source: t.source, target, exists: fs.existsSync(target) };
  });

  return {
    artistDir,
    albumDir,
    artistExists: !!existingArtist,
    albumExists: !!existingAlbum,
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
};

type HistoryEntry = {
  id: string;
  at: string;
  albums: HistoryAlbum[];
  moves: Move[];
  createdDirs: string[];
  removedDirs: string[];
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

const isInside = (child: string, parent: string) => {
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

export type ApplyAlbum = Pick<ImportAlbum, "id" | "artist" | "album" | "year" | "tracks" | "images">;

export type ApplyResult = {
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

    const plan = await previewTarget(musicFolder, { ...a, artist, album });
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
      if (fs.existsSync(f.target)) {
        skipped.push({ source: f.source, reason: `Already exists: ${path.relative(musicFolder, f.target)}` });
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
    });
    done.push({ artist, album, folder: path.relative(musicFolder, albumPath) });
  }

  for (const dir of touchedSourceDirs) {
    await pruneEmptyDirs(dir, sourceRoot, entry.removedDirs);
  }

  if (entry.moves.length) {
    const history = readHistory();
    history.push(entry);
    writeHistory(history);
  }

  return {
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
  if (index < 0) return { restored: 0, failed: [] as string[] };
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
  return { restored, failed };
};
