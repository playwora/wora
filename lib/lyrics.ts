import axios from "axios";
import type { MusicTags } from "@/bindings";

export const fetchLyrics = async (
  metadata: MusicTags,
  duration: number,
): Promise<{ type: "synced" | "plain"; lyrics: string } | undefined> => {
  const response = await axios.get("https://lrclib.net/api/search", {
    params: {
      q: `${metadata.title} ${metadata.artist}`,
    },
  });

  const data = response.data;

  const songs = data.filter(
    (song: {
      duration: number;
      syncedLyrics: string | null;
      plainLyrics: string | null;
    }) =>
      Math.abs(song.duration - duration) <= 2.5 &&
      (song.syncedLyrics !== null || song.plainLyrics !== null),
  );

  if (songs.length === 0) {
    return undefined;
  }

  songs.sort(
    (
      a: { syncedLyrics: string | null },
      b: { syncedLyrics: string | null },
    ) => {
      if (a.syncedLyrics && !b.syncedLyrics) {
        return -1;
      } else if (!a.syncedLyrics && b.syncedLyrics) {
        return 1;
      } else {
        return 0;
      }
    },
  );

  if (songs[0].syncedLyrics) {
    return { type: "synced", lyrics: songs[0].syncedLyrics };
  } else if (songs[0].plainLyrics) {
    return { type: "plain", lyrics: songs[0].plainLyrics };
  }
};
