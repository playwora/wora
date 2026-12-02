// Last.fm client for the renderer. All API calls (and the session key) live
// in the main process; see main/helpers/lastfm-service.ts.

import type { Song } from "@/context/playerContext";

const log = (message: string, data?: unknown, level: "info" | "warn" | "error" = "info") => {
  if (process.env.NODE_ENV !== "production") {
    console[level === "info" ? "log" : level](`[Last.fm] ${message}`, data ?? "");
  }
  try {
    window.ipc?.send("lastfm:log", {
      level,
      message: data ? `${message}: ${typeof data === "object" ? JSON.stringify(data) : data}` : message,
    });
  } catch {
    // ignore
  }
};

const trackPayload = (song: Song) => ({
  artist: song.artist,
  track: song.name,
  album: song.album?.name && song.album.name !== "Unknown Album" ? song.album.name : undefined,
  albumArtist:
    song.album?.artist && song.album.artist !== song.artist ? song.album.artist : undefined,
  duration: song.duration ? Math.round(song.duration) : undefined,
  trackNumber: song.trackNumber || undefined,
});

/**
 * Start browser-based authorisation and wait for the user to approve it.
 * Resolves with the username, or throws with a readable message.
 */
export const connectLastFm = async (
  opts: { timeoutMs?: number; signal?: AbortSignal } = {},
): Promise<string> => {
  const start = await window.ipc.invoke("lastfm:startAuth");
  if (!start?.success) throw new Error(start?.error || "Could not start Last.fm sign-in");

  const deadline = Date.now() + (opts.timeoutMs ?? 3 * 60 * 1000);
  while (Date.now() < deadline) {
    if (opts.signal?.aborted) throw new Error("Cancelled");
    await new Promise((r) => setTimeout(r, 3000));
    const res = await window.ipc.invoke("lastfm:completeAuth", start.token);
    if (res?.success) return res.username;
    if (!res?.pending) throw new Error(res?.error || "Last.fm sign-in failed");
  }
  throw new Error("Timed out waiting for Last.fm approval");
};

export const disconnectLastFm = async () => {
  await window.ipc.invoke("lastfm:logout");
  try {
    localStorage.removeItem("lastfm_user_cache");
  } catch {
    // ignore
  }
};

export const updateNowPlaying = async (song: Song): Promise<boolean> => {
  try {
    const res = await window.ipc.invoke("lastfm:updateNowPlaying", trackPayload(song));
    if (!res?.success) log("Failed to update now playing", res?.error, "warn");
    return !!res?.success;
  } catch (error) {
    log("Error updating now playing", error, "error");
    return false;
  }
};

/** `startedAt` is the unix time (seconds) the track started playing. */
export const scrobbleTrack = async (song: Song, startedAt: number): Promise<boolean> => {
  try {
    const res = await window.ipc.invoke("lastfm:scrobbleTrack", {
      ...trackPayload(song),
      timestamp: String(startedAt),
    });
    if (!res?.success) log("Failed to scrobble track", res?.error, "warn");
    return !!res?.success;
  } catch (error) {
    log("Error scrobbling track", error, "error");
    return false;
  }
};

const USER_CACHE_KEY = "lastfm_user_cache";
const USER_CACHE_MS = 24 * 60 * 60 * 1000;

export const getUserInfo = async (username: string): Promise<any> => {
  try {
    const cached = JSON.parse(localStorage.getItem(USER_CACHE_KEY) || "null");
    if (cached && cached.username === username && cached.expiry > Date.now()) {
      return cached.user;
    }
  } catch {
    // ignore
  }

  const res = await window.ipc.invoke("lastfm:getUserInfo");
  if (!res?.success) return null;
  try {
    localStorage.setItem(
      USER_CACHE_KEY,
      JSON.stringify({ user: res.user, username, expiry: Date.now() + USER_CACHE_MS }),
    );
  } catch {
    // ignore
  }
  return res.user;
};

export const loveTrack = async (artist: string, track: string, love = true) => {
  const res = await window.ipc.invoke("lastfm:loveTrack", { artist, track, love });
  return !!res?.success;
};
