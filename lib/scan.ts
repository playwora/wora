import { readDir } from "@tauri-apps/plugin-fs";
import { db } from "./db/proxy";
import { albums, songs } from "./db/schema";
import { commands } from "@/bindings";
import { eq } from "drizzle-orm";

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
      }),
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

        const albumId = await searchOrCreateAlbum(albumName);

        return {
          name: tags.title,
          artist: tags.artist,
          duration: song.file[0].duration,
          path: song.file[0].path,
          lossless:
            song.file[0].bit_depth > 16 || song.file[0].sample_rate > 44100,
          album: albumId, // <-- connect song → album here
        };
      }),
    );

    await db.insert(songs).values(songValues);
  } else {
    console.error(metadata.error);
  }
}

async function searchOrCreateAlbum(name: string): Promise<number> {
  const existing = await db
    .select()
    .from(albums)
    .where(eq(albums.name, name))
    .get();

  if (existing) return existing.id;

  const inserted = await db.insert(albums).values({ name }).returning().get();

  const album = inserted;

  if (!album) {
    throw new Error(`Failed to insert album "${name}"`);
  }

  return album.id;
}
