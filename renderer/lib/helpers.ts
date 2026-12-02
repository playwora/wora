import { Song } from "@/context/playerContext";
import type { IAudioMetadata } from "music-metadata";
import { useState, useEffect } from "react";

export interface LyricLine {
  time: number;
  text: string;
}

export const convertTime = (seconds: number) => {
  if (!seconds || !Number.isFinite(seconds)) return "--:--";

  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const secs = Math.floor(seconds % 60)
    .toString()
    .padStart(2, "0");

  if (hours > 0) {
    return `${hours}:${minutes.toString().padStart(2, "0")}:${secs}`;
  }
  return `${minutes}:${secs}`;
};

/* ------------------------------------------------------------------------ */
/* Lyrics                                                                    */
/* ------------------------------------------------------------------------ */

// [mm:ss], [mm:ss.x], [mm:ss.xx], [mm:ss.xxx], also [mm:ss:xx]
const TIME_TAG = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;
const OFFSET_TAG = /^\[offset:\s*([+-]?\d+)\s*\]/im;

export const isSyncedLyrics = (lyrics: string): boolean => {
  TIME_TAG.lastIndex = 0;
  return TIME_TAG.test(lyrics);
};

/**
 * Parse LRC (synced) or plain lyrics. Plain lyrics get sequential pseudo
 * times so they can still be listed and keyed.
 */
export const parseLyrics = (lyrics: string): LyricLine[] => {
  if (!lyrics) return [];

  if (!isSyncedLyrics(lyrics)) {
    return lyrics
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .map((text, i) => ({ time: i, text }));
  }

  const offsetMatch = lyrics.match(OFFSET_TAG);
  // LRC offset is in ms; positive means lyrics should appear earlier.
  const offset = offsetMatch ? parseInt(offsetMatch[1], 10) / 1000 : 0;

  const lines: LyricLine[] = [];
  for (const raw of lyrics.split(/\r?\n/)) {
    TIME_TAG.lastIndex = 0;
    const times: number[] = [];
    let match: RegExpExecArray | null;
    let lastEnd = 0;
    while ((match = TIME_TAG.exec(raw))) {
      if (match.index !== lastEnd) break; // tags must be at line start
      const min = parseInt(match[1], 10);
      const sec = parseInt(match[2], 10);
      const frac = match[3] ? parseInt(match[3], 10) / Math.pow(10, match[3].length) : 0;
      times.push(Math.max(0, min * 60 + sec + frac - offset));
      lastEnd = TIME_TAG.lastIndex;
    }
    if (!times.length) continue;

    const text = raw.slice(lastEnd).trim() || "...";
    for (const time of times) lines.push({ time, text });
  }

  lines.sort((a, b) => a.time - b.time);
  // Keep keys unique for React even if two lines share a timestamp.
  for (let i = 1; i < lines.length; i++) {
    if (lines[i].time <= lines[i - 1].time) lines[i].time = lines[i - 1].time + 0.001;
  }
  return lines;
};

/** Index of the line that should be highlighted at `position` seconds. */
export const findLyricIndex = (lines: LyricLine[], position: number, lead = 0.25) => {
  const t = position + lead;
  let lo = 0;
  let hi = lines.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid].time <= t) {
      found = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return found;
};

const LRCLIB = "https://lrclib.net/api";
const LRCLIB_HEADERS = { "Lrclib-Client": "Wora (https://github.com/playwora/wora)" };

const pickLyrics = (entry: any): string | null =>
  entry?.syncedLyrics || entry?.plainLyrics || null;

export const fetchLyrics = async (
  meta: { title?: string; artist?: string; album?: string; duration?: number },
  signal?: AbortSignal,
): Promise<string | null> => {
  if (!meta.title || !meta.artist) return null;

  try {
    // Exact match first: most accurate when tags are clean.
    const exact = new URLSearchParams({
      track_name: meta.title,
      artist_name: meta.artist,
    });
    if (meta.album) exact.set("album_name", meta.album);
    if (meta.duration) exact.set("duration", String(Math.round(meta.duration)));

    const res = await fetch(`${LRCLIB}/get?${exact}`, { headers: LRCLIB_HEADERS, signal });
    if (res.ok) {
      const hit = pickLyrics(await res.json());
      if (hit) return hit;
    }

    const search = await fetch(
      `${LRCLIB}/search?${new URLSearchParams({ track_name: meta.title, artist_name: meta.artist })}`,
      { headers: LRCLIB_HEADERS, signal },
    );
    if (!search.ok) return null;
    const results: any[] = await search.json();

    const candidates = results
      .filter(
        (r) =>
          (r.syncedLyrics || r.plainLyrics) &&
          (!meta.duration || Math.abs((r.duration || 0) - meta.duration) <= 5),
      )
      .sort((a, b) => Number(!!b.syncedLyrics) - Number(!!a.syncedLyrics));

    return pickLyrics(candidates[0]);
  } catch {
    return null;
  }
};

/* ------------------------------------------------------------------------ */
/* Metadata                                                                  */
/* ------------------------------------------------------------------------ */

type MetadataResponse = {
  metadata: IAudioMetadata | null;
  favourite: boolean;
  lyrics: string | null;
};

/**
 * Tag/format metadata, favourite state and lyrics for the playing file.
 * Results from a previous file are discarded so fast skipping never shows
 * stale data.
 */
export const useAudioMetadata = (file: string | undefined) => {
  const [metadata, setMetadata] = useState<IAudioMetadata | null>(null);
  const [lyrics, setLyrics] = useState<string | null>(null);
  const [favourite, setFavourite] = useState<boolean>(false);

  useEffect(() => {
    setMetadata(null);
    setLyrics(null);
    setFavourite(false);
    if (!file) return;

    let cancelled = false;
    const controller = new AbortController();

    (async () => {
      try {
        const res: MetadataResponse = await window.ipc.invoke("getSongMetadata", file);
        if (cancelled) return;
        setMetadata(res.metadata);
        setFavourite(!!res.favourite);

        if (res.lyrics) {
          setLyrics(res.lyrics);
          return;
        }

        const common = res.metadata?.common;
        const online = await fetchLyrics(
          {
            title: common?.title,
            artist: common?.artist,
            album: common?.album,
            duration: res.metadata?.format?.duration,
          },
          controller.signal,
        );
        if (!cancelled) setLyrics(online);
      } catch (error: any) {
        if (!cancelled) console.error("Failed to fetch metadata:", error?.message);
      }
    })();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [file]);

  return { metadata, lyrics, favourite, setFavourite };
};

/* ------------------------------------------------------------------------ */
/* Discord                                                                   */
/* ------------------------------------------------------------------------ */

export const updateDiscordState = (song: Song | null, playing: boolean, seek = 0) => {
  if (!song) {
    window.ipc.send("set-rpc-state", { playing: false });
    return;
  }
  window.ipc.send("set-rpc-state", {
    playing,
    details: song.name,
    state: song.artist,
    album: song.album?.name,
    albumArtist: song.album?.artist,
    seek,
    duration: song.duration,
  });
};

export const resetDiscordState = (): void => {
  window.ipc.send("set-rpc-state", { playing: false });
};

export const shuffleArray = <T,>(array: T[]): T[] => {
  const newArray = array.slice();
  for (let i = newArray.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [newArray[i], newArray[j]] = [newArray[j], newArray[i]];
  }
  return newArray;
};
