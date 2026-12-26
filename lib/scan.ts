import { emit } from "@tauri-apps/api/event";
import { watchImmediate } from "@tauri-apps/plugin-fs";
import { inArray, isNotNull, notInArray, sql } from "drizzle-orm";

import { commands, type TrackMetadata_Serialize as Track } from "@/bindings";

import { db } from "./db/proxy";
import { albums, songs } from "./db/schema";
import { log } from "./logger";

// @hiaaryan: Small enough that progress moves and one statement stays under SQLite's bound-value
// limit.
const BATCH = 64;

// @hiaaryan: The folder must sit still this long, so an album being copied in is read once.
const QUIET = 2000;

type Album = { name: string | null; artist: string | null };

const albumKey = ({ name, artist }: Album) => `${name}\u0000${artist}`;

function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size));
  }
  return out;
}

// @hiaaryan: Albums go first, since a song row points at its album by id.
async function store(tracks: Track[], stamps: Map<string, number | null>) {
  // @hiaaryan: One row per album, with the first cover and year any of its tracks carries.
  const found = new Map<string, typeof albums.$inferInsert>();

  for (const { tags, cover } of tracks) {
    if (!tags) continue;

    const key = albumKey(tags.album);
    const album = found.get(key);

    found.set(key, {
      name: tags.album.name,
      artist: tags.album.artist,
      year: album?.year ?? (tags.album.year || null),
      cover: album?.cover ?? cover,
    });
  }

  if (found.size === 0) return;

  // @hiaaryan: A kept album gives back its own id, and keeps its cover unless this batch brought
  // one.
  const kept = await db
    .insert(albums)
    .values([...found.values()])
    .onConflictDoUpdate({
      target: [albums.name, albums.artist],
      set: {
        year: sql`coalesce(excluded.year, ${albums.year})`,
        cover: sql`coalesce(excluded.cover, ${albums.cover})`,
      },
    })
    .returning({ id: albums.id, name: albums.name, artist: albums.artist });

  const ids = new Map(kept.map((album) => [albumKey(album), album.id]));

  // @hiaaryan: Written over its own row, so an id the app may be holding stays the same.
  await db
    .insert(songs)
    .values(
      tracks.flatMap(({ file, tags }) =>
        tags
          ? {
              path: file.path,
              stamp: stamps.get(file.path),
              name: tags.title,
              artist: tags.artist,
              duration: file.duration,
              track: tags.track || null,
              disc: tags.disc || null,
              album: ids.get(albumKey(tags.album)),
            }
          : [],
      ),
    )
    .onConflictDoUpdate({
      target: songs.path,
      set: {
        stamp: sql`excluded.stamp`,
        name: sql`excluded.name`,
        artist: sql`excluded.artist`,
        duration: sql`excluded.duration`,
        track: sql`excluded.track`,
        disc: sql`excluded.disc`,
        album: sql`excluded.album`,
      },
    });
}

// @hiaaryan: Reads only files that are new or changed. Resolves to whether anything was different.
export async function scan(
  folder: string,
  onProgress?: (percent: number) => void,
): Promise<boolean> {
  const [found, kept] = await Promise.all([
    commands.walk(folder),
    db.select({ path: songs.path, stamp: songs.stamp }).from(songs),
  ]);

  // @hiaaryan: An unplugged drive walks as empty too, and that must not empty the library.
  if (found.length === 0) return false;

  const known = new Map<string, number | null>();
  for (const { path, stamp } of kept) if (path) known.set(path, stamp);

  // @hiaaryan: Files on disk are struck off `known`; what is left is no longer in the folder.
  const stamps = new Map<string, number | null>();
  for (const { path, stamp } of found) {
    if (known.get(path) !== stamp) stamps.set(path, stamp);
    known.delete(path);
  }

  if (stamps.size === 0 && known.size === 0) return false;

  let read = 0;
  for (const paths of chunk([...stamps.keys()], BATCH)) {
    await store(await commands.read(paths), stamps);
    onProgress?.(((read += paths.length) / stamps.size) * 100);
  }

  for (const paths of chunk([...known.keys()], BATCH)) {
    await db.delete(songs).where(inArray(songs.path, paths));
  }

  // @hiaaryan: Last, once no song points at them: albums left with no tracks.
  await db
    .delete(albums)
    .where(
      notInArray(
        albums.id,
        db
          .select({ id: songs.album })
          .from(songs)
          .where(isNotNull(songs.album)),
      ),
    );

  return true;
}

let unwatch: (() => void) | undefined;
let timer: ReturnType<typeof setTimeout> | undefined;
let scanning = false;
let stale = false;

// @hiaaryan: One scan at a time: a change during one marks it stale, and it runs once more.
async function rescan(folder: string) {
  if (scanning) return void (stale = true);
  scanning = true;

  do {
    stale = false;

    try {
      // @hiaaryan: Every list on screen reads the database again when it hears this.
      if (await scan(folder)) await emit("library-change");
    } catch (error) {
      log(`Rescan failed: ${error}`, "error");
    }
  } while (stale);

  scanning = false;
}

// @hiaaryan: Scans now, then on every change. Following another folder lets go of the one before.
export async function follow(
  folder: string,
  onProgress?: (percent: number) => void,
) {
  unwatch?.();
  unwatch = undefined;

  try {
    await scan(folder, onProgress);
  } finally {
    // @hiaaryan: Watched even when that scan failed: the next change gets another try.
    unwatch = await watchImmediate(
      folder,
      () => {
        clearTimeout(timer);
        timer = setTimeout(() => void rescan(folder), QUIET);
      },
      { recursive: true },
    );
  }
}
