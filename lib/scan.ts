import { readDir } from "@tauri-apps/plugin-fs";
import { metadata } from "./metadata";
import { db } from "./db/proxy";
import { songs } from "./db/schema";
import { commands } from "@/bindings";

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
    await db.insert(songs).values(
      metadata.data.map((m) => ({
        path: m.path,
        name: m.tags[0].title,
        artist: m.tags[0].artist,
        duration: m.duration,
        lossless: false,
      }))
    );
  } else {
    console.error(metadata.error);
  }
}
