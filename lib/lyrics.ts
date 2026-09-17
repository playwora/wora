import axios from "axios";

import type { MusicTags } from "@/bindings";

// @hiaaryan: A search hit from lrclib, narrowed to the fields this module reads.
interface LrcLibSong {
  duration: number;
  syncedLyrics: string | null;
  plainLyrics: string | null;
}

// @hiaaryan: What a successful lookup yields; import this rather than restating the shape.
export interface Lyrics {
  type: "synced" | "plain";
  lyrics: string;
}

export const fetchLyrics = async (
  metadata: MusicTags,
  duration: number,
): Promise<Lyrics | undefined> => {
  const response = await axios.get<LrcLibSong[]>(
    "https://lrclib.net/api/search",
    {
      params: {
        q: `${metadata.title} ${metadata.artist}`,
      },
      // @hiaaryan: Without this the request can hang forever, and so can the card's spinner.
      timeout: 8000,
    },
  );

  const songs = response.data.filter(
    (song) =>
      Math.abs(song.duration - duration) <= 2.5 &&
      (song.syncedLyrics !== null || song.plainLyrics !== null),
  );

  if (songs.length === 0) {
    return undefined;
  }

  songs.sort((a, b) => {
    if (a.syncedLyrics && !b.syncedLyrics) {
      return -1;
    } else if (!a.syncedLyrics && b.syncedLyrics) {
      return 1;
    } else {
      return 0;
    }
  });

  if (songs[0].syncedLyrics) {
    return { type: "synced", lyrics: songs[0].syncedLyrics };
  } else if (songs[0].plainLyrics) {
    return { type: "plain", lyrics: songs[0].plainLyrics };
  }
};
