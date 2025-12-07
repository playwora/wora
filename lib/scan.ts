import { readDir } from "@tauri-apps/plugin-fs";
import { and, eq, isNull } from "drizzle-orm";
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

export async function scan(dirPath: string): Promise<void> {
  const files: string[] = [];

  const traverse = async (path: string): Promise<void> => {
    const entries = await readDir(path);
    await Promise.all(
      entries.map(async (entry) => {
        const fullPath = `${path}/${entry.name}`;
        if (entry.isDirectory) return traverse(fullPath);
        if (hasAudioExtension(entry.name)) files.push(fullPath);
      })
    );
  };

  await traverse(dirPath);

  if (files.length === 0) {
    console.log("no audio files found");
    return;
  }

  const metadata = await commands.read(files);
  if (metadata.status === "ok") {
    await db.delete(songs);
    await db.delete(albums);
    const songValues = await Promise.all(
      metadata.data.map(async (song) => {
        // adjust this depending on your actual metadata shape
        const tags = song.tags[0]; // or just `song.tags` if it's not an array
        const albumName = tags.album ?? "Unknown Album";

        const albumId = await searchOrCreateAlbum(
          albumName,
          "Unknown Artist",
          2005
        );

        return {
          name: tags.title,
          artist: tags.artist,
          duration: song.file[0].duration,
          path: song.file[0].path,
          lossless:
            song.file[0].bit_depth > 16 || song.file[0].sample_rate > 44100,
          album: albumId,
        };
      })
    );

    await db.insert(songs).values(songValues);
  } else {
    console.error(metadata.error);
  }
}

export async function searchOrCreateAlbum(
  name: string,
  artist?: string | null,
  year?: number | null
): Promise<number> {
  const artistVal = artist ?? null;
  const yearVal = year ?? null;

  const inserted = await db
    .insert(albums)
    .values({
      name,
      artist: artistVal,
      year: yearVal,
    })
    .onConflictDoNothing({
      target: [albums.name, albums.artist, albums.year],
    })
    .returning({ id: albums.id })
    .get();

  if (inserted) {
    return inserted.id;
  }

  const existing = await db
    .select({ id: albums.id })
    .from(albums)
    .where(
      and(
        eq(albums.name, name),
        artistVal === null
          ? isNull(albums.artist)
          : eq(albums.artist, artistVal),
        yearVal === null ? isNull(albums.year) : eq(albums.year, yearVal)
      )
    )
    .get();

  if (!existing) {
    throw new Error(`Failed to fetch album "${name}" after insert/conflict`);
  }

  return existing.id;
}
