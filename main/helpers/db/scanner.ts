import fs from "fs";
import path from "path";
import crypto from "crypto";
import { app } from "electron";
import { parseFile, selectCover, type IAudioMetadata } from "music-metadata";
import { and, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { sameArtist } from "../names";
import { db } from "./connectDB";
import { albums, playlistSongs, songs } from "./schema";

const ART_DIR = path.join(app.getPath("userData"), "utilities/uploads/covers");

export const AUDIO_EXTENSIONS = new Set([
  ".mp3",
  ".mpeg",
  ".opus",
  ".ogg",
  ".oga",
  ".wav",
  ".aac",
  ".caf",
  ".m4a",
  ".m4b",
  ".mp4",
  ".weba",
  ".webm",
  ".flac",
]);

const IMAGE_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".gif", ".bmp", ".webp"]);

// Preferred folder-art filenames, best first.
const COVER_NAME_PRIORITY = [/^cover$/i, /^folder$/i, /^front$/i, /^album(art)?/i];

const DISC_FOLDER = /^(cd|disc|disk)\s*\d+/i;

// Folders inside the library that are never scanned (matched by name,
// case-insensitively, at any depth). Download staging folders hold
// incomplete or unsorted files that shouldn't show up as library tracks.
const IGNORED_FOLDERS = new Set(["soulseek downloads"]);

// Specific absolute paths to skip (e.g. a custom downloads folder chosen
// on the Import page).
let ignoredPaths = new Set<string>();
export const setIgnoredPaths = (paths: (string | null | undefined)[]) => {
  ignoredPaths = new Set(paths.filter(Boolean).map((p) => path.resolve(p as string)));
};

const PARSE_CONCURRENCY = 4;

type AlbumRow = typeof albums.$inferSelect;

export type ScanProgress = {
  phase: "walking" | "reading" | "cleaning" | "done";
  processed: number;
  total: number;
  added: number;
  updated: number;
  removed: number;
};

type ScanOptions = {
  /** Re-read every file even if its size/mtime haven't changed. */
  force?: boolean;
  onProgress?: (progress: ScanProgress) => void;
};

type FoundFile = { filePath: string; size: number; mtime: number };

/* ------------------------------------------------------------------------ */
/* Filesystem walk                                                           */
/* ------------------------------------------------------------------------ */

async function walkLibrary(root: string) {
  const files: FoundFile[] = [];
  const imagesByDir = new Map<string, string[]>();
  const visited = new Set<string>();

  const walk = async (dir: string) => {
    let real: string;
    try {
      real = await fs.promises.realpath(dir);
    } catch {
      return;
    }
    if (visited.has(real)) return; // symlink loop protection
    visited.add(real);

    let entries: fs.Dirent[];
    try {
      entries = await fs.promises.readdir(dir, { withFileTypes: true });
    } catch (err) {
      console.error(`Error reading directory ${dir}:`, err);
      return;
    }

    const images: string[] = [];
    const subdirs: string[] = [];

    for (const entry of entries) {
      // Skip hidden files, including macOS "._" AppleDouble files that
      // appear on non-HFS drives and carry audio extensions.
      if (entry.name.startsWith(".")) continue;

      const full = path.join(dir, entry.name);
      let isDir = entry.isDirectory();
      let isFile = entry.isFile();

      if (entry.isSymbolicLink()) {
        try {
          const st = await fs.promises.stat(full);
          isDir = st.isDirectory();
          isFile = st.isFile();
        } catch {
          continue;
        }
      }

      if (isDir) {
        if (!IGNORED_FOLDERS.has(entry.name.toLowerCase()) && !ignoredPaths.has(path.resolve(full))) {
          subdirs.push(full);
        }
        continue;
      }
      if (!isFile) continue;

      const ext = path.extname(entry.name).toLowerCase();
      if (AUDIO_EXTENSIONS.has(ext)) {
        try {
          const st = await fs.promises.stat(full);
          files.push({ filePath: full, size: st.size, mtime: st.mtimeMs });
        } catch (err) {
          console.error(`Error accessing ${full}:`, err);
        }
      } else if (IMAGE_EXTENSIONS.has(ext)) {
        images.push(entry.name);
      }
    }

    if (images.length) imagesByDir.set(dir, images);

    for (const sub of subdirs) {
      await walk(sub);
    }
  };

  await walk(root);
  files.sort((a, b) => a.filePath.localeCompare(b.filePath));
  return { files, imagesByDir };
}

/* ------------------------------------------------------------------------ */
/* Cover art                                                                 */
/* ------------------------------------------------------------------------ */

const MIME_TO_EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/bmp": "bmp",
};

async function saveEmbeddedArt(data: Uint8Array, format?: string) {
  // Hash the full image: hashing only a prefix collides for images that
  // share large identical headers (EXIF / ICC profiles).
  const hash = crypto.createHash("sha1").update(data).digest("hex");
  const ext = (format && MIME_TO_EXT[format.toLowerCase()]) || "jpg";
  const artPath = path.join(ART_DIR, `${hash}.${ext}`);
  if (!fs.existsSync(artPath)) {
    await fs.promises.writeFile(artPath, data);
  }
  return artPath;
}

async function saveFolderArt(imagePath: string) {
  const stats = await fs.promises.stat(imagePath);
  const hash = crypto
    .createHash("sha1")
    .update(`${imagePath}-${stats.size}-${stats.mtimeMs}`)
    .digest("hex");
  const ext = path.extname(imagePath).slice(1).toLowerCase() || "jpg";
  const artPath = path.join(ART_DIR, `${hash}.${ext}`);
  if (!fs.existsSync(artPath)) {
    await fs.promises.copyFile(imagePath, artPath);
  }
  return artPath;
}

function pickFolderImage(dir: string, imagesByDir: Map<string, string[]>) {
  const candidates = (d: string) => imagesByDir.get(d) || [];

  const choose = (d: string) => {
    const imgs = candidates(d);
    if (!imgs.length) return null;
    for (const pattern of COVER_NAME_PRIORITY) {
      const hit = imgs.find((f) => pattern.test(path.parse(f).name));
      if (hit) return path.join(d, hit);
    }
    // Avoid obvious non-front images when falling back.
    const fallback =
      imgs.find((f) => !/back|inlay|cd|disc|tray|booklet/i.test(f)) || imgs[0];
    return path.join(d, fallback);
  };

  const own = choose(dir);
  if (own) return own;

  // Multi-disc releases often keep art in the parent of CD1/CD2 folders.
  if (DISC_FOLDER.test(path.basename(dir))) {
    return choose(path.dirname(dir));
  }
  return null;
}

/* ------------------------------------------------------------------------ */
/* Album resolution                                                          */
/* ------------------------------------------------------------------------ */

const VARIOUS = "Various Artists";

class AlbumResolver {
  private cache = new Map<string, AlbumRow>();

  constructor(private force: boolean) {}

  private remember(album: AlbumRow, ...keys: string[]) {
    for (const k of keys) this.cache.set(k, album);
    return album;
  }

  private async findBy(name: string, column: "artist" | "folder", value: string) {
    const col = column === "artist" ? albums.artist : albums.folder;
    const rows = await db
      .select()
      .from(albums)
      .where(
        and(
          sql`lower(${albums.name}) = lower(${name})`,
          sql`lower(${col}) = lower(${value})`,
        ),
      )
      .limit(1);
    return rows[0];
  }

  private queue: Promise<unknown> = Promise.resolve();

  /**
   * Serialised: files are parsed in parallel, and two tracks of a new album
   * resolving at the same time must not both insert it.
   */
  resolve(
    meta: IAudioMetadata,
    folder: string,
    trackArtist: string,
    artPath: string | null,
  ): Promise<AlbumRow> {
    const run = this.queue.then(() => this.resolveNow(meta, folder, trackArtist, artPath));
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async resolveNow(
    meta: IAudioMetadata,
    folder: string,
    trackArtist: string,
    artPath: string | null,
  ): Promise<AlbumRow> {
    const name = meta.common.album?.trim() || "Unknown Album";
    const explicitArtist =
      meta.common.albumArtist?.trim() ||
      (meta.common.compilation ? VARIOUS : null);
    const year = meta.common.year ?? null;

    let album: AlbumRow | undefined;
    const lname = name.toLowerCase();

    if (explicitArtist) {
      const key = `a:${lname}|${explicitArtist.toLowerCase()}`;
      album = this.cache.get(key) || (await this.findBy(name, "artist", explicitArtist));
      if (!album) {
        // The album's artist may have been renamed to a canonical spelling
        // ("Iver, Bon" -> "Bon Iver"); the folder still identifies it.
        const inFolder = await this.findBy(name, "folder", folder);
        if (inFolder?.artist && sameArtist(inFolder.artist, explicitArtist)) album = inFolder;
      }
      if (album) this.remember(album, key);
    } else {
      // No ALBUMARTIST tag: tracks of one album usually share a folder, even
      // when their track artists differ (compilations, "feat." credits).
      const folderKey = `f:${lname}|${folder.toLowerCase()}`;
      album = this.cache.get(folderKey) || (await this.findBy(name, "folder", folder));

      if (
        album &&
        album.artist &&
        !sameArtist(album.artist, trackArtist) &&
        album.artist !== VARIOUS
      ) {
        await db.update(albums).set({ artist: VARIOUS }).where(eq(albums.id, album.id));
        album = { ...album, artist: VARIOUS };
      }

      if (!album) {
        const artistKey = `a:${lname}|${trackArtist.toLowerCase()}`;
        album = this.cache.get(artistKey) || (await this.findBy(name, "artist", trackArtist));
      }
      if (album) this.remember(album, folderKey);
    }

    if (!album) {
      const [created] = await db
        .insert(albums)
        .values({
          name,
          artist: explicitArtist || trackArtist,
          year,
          cover: artPath,
          folder,
        })
        .returning();
      album = created;
    } else {
      // Fill in gaps; on a forced rescan let the tags win.
      const patch: Partial<AlbumRow> = {};
      if (year && (this.force ? album.year !== year : !album.year)) patch.year = year;
      if (artPath && (this.force ? album.cover !== artPath : !album.cover)) patch.cover = artPath;
      // Also follow albums whose folder was moved or renamed.
      if (album.folder !== folder && (!album.folder || !fs.existsSync(album.folder))) patch.folder = folder;
      if (Object.keys(patch).length) {
        await db.update(albums).set(patch).where(eq(albums.id, album.id));
        album = { ...album, ...patch };
      }
    }

    const artistKey = `a:${lname}|${(album.artist || "").toLowerCase()}`;
    const folderKey = `f:${lname}|${folder.toLowerCase()}`;
    return this.remember(album, artistKey, folderKey);
  }
}

/* ------------------------------------------------------------------------ */
/* Track processing                                                          */
/* ------------------------------------------------------------------------ */

const LEADING_TRACK_NO = /^(\d{1,3})(?:\s*[-._)]\s*|\s+)/;

function titleFromFilename(filePath: string) {
  const base = path.parse(filePath).name;
  return base.replace(LEADING_TRACK_NO, "").trim() || base;
}

function trackNoFromFilename(filePath: string) {
  const m = path.parse(filePath).name.match(LEADING_TRACK_NO);
  return m ? parseInt(m[1], 10) : null;
}

const finite = (n: unknown) =>
  typeof n === "number" && Number.isFinite(n) ? n : null;

async function readTrack(
  file: FoundFile,
  imagesByDir: Map<string, string[]>,
  folderArtCache: Map<string, Promise<string | null>>,
  resolver: AlbumResolver,
) {
  const meta = await parseFile(file.filePath, {
    skipPostHeaders: true,
    skipCovers: false,
    duration: true,
    includeChapters: false,
  });

  const { common, format } = meta;
  const folder = path.dirname(file.filePath);

  let artPath: string | null = null;
  const cover = common.picture?.length ? selectCover(common.picture) : null;
  if (cover?.data) {
    try {
      artPath = await saveEmbeddedArt(cover.data, cover.format);
    } catch (err) {
      console.error(`Error saving embedded art for ${file.filePath}:`, err);
    }
  }
  if (!artPath) {
    if (!folderArtCache.has(folder)) {
      const img = pickFolderImage(folder, imagesByDir);
      folderArtCache.set(
        folder,
        img
          ? saveFolderArt(img).catch((err) => {
              console.error(`Error saving folder art ${img}:`, err);
              return null;
            })
          : Promise.resolve(null),
      );
    }
    artPath = await folderArtCache.get(folder)!;
  }

  const trackArtist = common.artist?.trim() || common.albumArtist?.trim() || "Unknown Artist";
  const album = await resolver.resolve(meta, folder, trackArtist, artPath);

  return {
    filePath: file.filePath,
    name: common.title?.trim() || titleFromFilename(file.filePath),
    artist: trackArtist,
    duration: Math.round(format.duration || 0),
    albumId: album.id,
    trackNumber: common.trackNumber ?? trackNoFromFilename(file.filePath),
    discNumber: common.discNumber ?? null,
    genre: common.genres?.[0] ?? null,
    codec: format.codec || format.container || null,
    sampleRate: finite(format.sampleRate),
    bitDepth: finite(format.bitsPerSample),
    bitrate: finite(format.bitrate) ? Math.round(format.bitrate!) : null,
    lossless: !!format.lossless,
    replayGainTrack: finite(common.replayGainTrackGain?.dB),
    replayGainTrackPeak: finite(common.replayGainTrackPeak?.ratio),
    replayGainAlbum: finite(common.replayGainAlbumGain?.dB),
    replayGainAlbumPeak: finite(common.replayGainAlbumPeak?.ratio),
    fileSize: file.size,
    mtime: file.mtime,
  };
}

async function runPool<T>(items: T[], limit: number, fn: (item: T) => Promise<void>) {
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const item = items[next++];
      await fn(item);
    }
  });
  await Promise.all(workers);
}

/* ------------------------------------------------------------------------ */
/* Public API                                                                */
/* ------------------------------------------------------------------------ */

let currentScan: Promise<ScanProgress> | null = null;

export function isScanning() {
  return currentScan !== null;
}

async function fillCoversFromFolders(imagesByDir: Map<string, string[]>) {
  const missing = await db
    .select({ id: albums.id, folder: albums.folder })
    .from(albums)
    .where(and(isNull(albums.cover), isNotNull(albums.folder)));
  for (const a of missing) {
    const img = pickFolderImage(a.folder!, imagesByDir);
    if (!img) continue;
    try {
      const cover = await saveFolderArt(img);
      await db.update(albums).set({ cover }).where(eq(albums.id, a.id));
    } catch (err) {
      console.error(`Error saving folder art ${img}:`, err);
    }
  }
}

/**
 * Scan `musicFolder` and bring the database in sync with it. Only one scan
 * runs at a time; concurrent callers share the in-flight scan.
 */
export function scanLibrary(musicFolder: string, options: ScanOptions = {}) {
  if (currentScan) return currentScan;
  currentScan = doScan(musicFolder, options).finally(() => {
    currentScan = null;
  });
  return currentScan;
}

async function doScan(musicFolder: string, { force = false, onProgress }: ScanOptions) {
  const started = Date.now();
  const progress: ScanProgress = {
    phase: "walking",
    processed: 0,
    total: 0,
    added: 0,
    updated: 0,
    removed: 0,
  };
  const emit = () => onProgress?.({ ...progress });
  emit();

  await fs.promises.mkdir(ART_DIR, { recursive: true });

  const { files, imagesByDir } = await walkLibrary(musicFolder);

  const existing = new Map(
    (
      await db
        .select({ id: songs.id, filePath: songs.filePath, mtime: songs.mtime, fileSize: songs.fileSize })
        .from(songs)
    ).map((r) => [r.filePath, r]),
  );

  const toRead = files.filter((f) => {
    const row = existing.get(f.filePath);
    return force || !row || row.mtime !== f.mtime || row.fileSize !== f.size;
  });

  progress.phase = "reading";
  progress.total = toRead.length;
  emit();

  // Rows with no mtime were reset by a schema migration: treat that first
  // rescan like a forced one so album covers/years get recomputed too.
  const migrated = [...existing.values()].some((r) => r.mtime == null);
  const resolver = new AlbumResolver(force || migrated);
  const folderArtCache = new Map<string, Promise<string | null>>();
  let lastEmit = 0;

  await runPool(toRead, PARSE_CONCURRENCY, async (file) => {
    try {
      const row = await readTrack(file, imagesByDir, folderArtCache, resolver);
      const prior = existing.get(file.filePath);
      if (prior) {
        await db.update(songs).set(row).where(eq(songs.id, prior.id));
        progress.updated++;
      } else {
        await db
          .insert(songs)
          .values(row)
          .onConflictDoUpdate({ target: songs.filePath, set: row });
        progress.added++;
      }
    } catch (err) {
      console.error(`Error processing ${file.filePath}:`, err);
    }
    progress.processed++;
    if (Date.now() - lastEmit > 250) {
      lastEmit = Date.now();
      emit();
    }
  });

  // Albums still without a cover: pick up images added to their folder since
  // the tracks were read (a dropped-in cover.jpg doesn't change the audio
  // files, so the incremental scan above wouldn't notice it).
  await fillCoversFromFolders(imagesByDir);

  progress.phase = "cleaning";
  emit();

  // Remove songs whose files are gone. If the walk found nothing at all but
  // the database has songs, the folder is probably an unmounted drive or a
  // permissions problem; don't wipe the library (and playlists) in that case.
  const found = new Set(files.map((f) => f.filePath));
  const missing = [...existing.values()].filter((r) => !found.has(r.filePath));

  if (files.length === 0 && existing.size > 0) {
    console.warn(
      `Scan of ${musicFolder} found no audio files; keeping ${existing.size} existing songs.`,
    );
  } else if (missing.length) {
    const ids = missing.map((m) => m.id);
    for (let i = 0; i < ids.length; i += 500) {
      const chunk = ids.slice(i, i + 500);
      await db.delete(playlistSongs).where(inArray(playlistSongs.songId, chunk));
      await db.delete(songs).where(inArray(songs.id, chunk));
    }
    progress.removed = missing.length;
  }

  await db.run(
    sql`DELETE FROM albums WHERE id NOT IN (SELECT DISTINCT albumId FROM songs WHERE albumId IS NOT NULL)`,
  );

  progress.phase = "done";
  emit();

  console.log(
    `Library scan finished in ${((Date.now() - started) / 1000).toFixed(1)}s: ` +
      `${files.length} files, ${progress.added} added, ${progress.updated} updated, ${progress.removed} removed`,
  );
  return progress;
}
