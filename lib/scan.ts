import { readDir } from "@tauri-apps/plugin-fs";

import { commands } from "@/bindings";

import { db } from "./db/proxy";
import { albums, songs } from "./db/schema";

const AUDIO_EXTENSIONS = ["mp3", "wav", "ogg", "flac", "aac", "m4a"] as const;
type AudioExtension = (typeof AUDIO_EXTENSIONS)[number];

const hasAudioExtension = (name: string): boolean => {
  const ext = name.split(".").pop()?.toLowerCase() as
    | AudioExtension
    | undefined;
  return !!ext && AUDIO_EXTENSIONS.includes(ext);
};

export async function scan(
  dirPath: string,
  onProgress?: (progress: number) => void,
): Promise<void> {
  const files: string[] = [];

  const traverse = async (path: string): Promise<void> => {
    const entries = await readDir(path);
    await Promise.all(
      entries.map(async (entry) => {
        const fullPath = `${path}/${entry.name}`;
        if (entry.isDirectory) return traverse(fullPath);
        if (hasAudioExtension(entry.name)) {
          files.push(fullPath);
          onProgress?.(Math.min(20, (files.length / 1000) * 20));
        }
      }),
    );
  };

  await traverse(dirPath);

  onProgress?.(20);

  if (files.length === 0) {
    onProgress?.(100);
    return;
  }

  onProgress?.(35);

  const metadata = await commands.read(files);

  onProgress?.(60);

  if (metadata.status === "ok") {
    await db.delete(songs);
    await db.delete(albums);
    onProgress?.(80);

    // One row per album, resolved in memory. Doing this per track meant an
    // upsert plus a lookup for every file — a few thousand round trips through
    // the SQL plugin, each its own transaction — to produce a few hundred rows.
    const albumKey = (name: string, artist: string) => `${name}\u0000${artist}`;
    const uniqueAlbums = new Map<
      string,
      {
        name: string;
        artist: string;
        year: number | null;
        cover: string | null;
      }
    >();

    for (const song of metadata.data) {
      const tags = song.tags[0];
      if (!tags) continue;
      const key = albumKey(tags.album.name, tags.album.artist);
      if (!uniqueAlbums.has(key)) {
        uniqueAlbums.set(key, {
          name: tags.album.name,
          artist: tags.album.artist,
          year: tags.album.year || null,
          cover: song.cover ?? null,
        });
      }
    }

    const albumIds = new Map<string, number>();
    for (const batch of chunk([...uniqueAlbums.values()], CHUNK_SIZE)) {
      const inserted = await db
        .insert(albums)
        .values(batch)
        .returning({ id: albums.id, name: albums.name, artist: albums.artist });

      for (const row of inserted) {
        albumIds.set(albumKey(row.name ?? "", row.artist ?? ""), row.id);
      }
    }

    onProgress?.(90);

    const rows = metadata.data.flatMap((song) => {
      const tags = song.tags[0];
      const file = song.file[0];
      if (!tags || !file) return [];

      const album = albumIds.get(albumKey(tags.album.name, tags.album.artist));
      if (album === undefined) return [];

      return [
        {
          name: tags.title,
          artist: tags.artist,
          duration: file.duration,
          path: file.path,
          lossless: file.lossless,
          album,
        },
      ];
    });

    for (const batch of chunk(rows, CHUNK_SIZE)) {
      await db.insert(songs).values(batch);
    }

    onProgress?.(100);
  } else {
    console.error(metadata.error);
    onProgress?.(100);
  }
}

/** Keeps each statement well under SQLite's bound-parameter limit. */
const CHUNK_SIZE = 100;

function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size));
  }
  return out;
}
