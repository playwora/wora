import { BrowserWindow, app, ipcMain, shell } from "electron";
import * as crypto from "crypto";
import * as fs from "fs";
import * as path from "path";
import * as electronLog from "electron-log";
import {
  getLastFmCredentials,
  getLastFmSettings,
  updateLastFmSettings,
} from "./db/connectDB";

/*
 * Last.fm integration.
 *
 * Talks to the Last.fm API directly using the user's own API account
 * (https://www.last.fm/api/account/create). Authentication uses the
 * desktop web-auth flow, so the user's Last.fm password never passes
 * through Wora. The session key stays in the main process.
 */

const lastFmLogger = electronLog.create({ logId: "lastfm" });
lastFmLogger.transports.file.fileName = "lastfm.log";
lastFmLogger.transports.file.level = "info";

const log = (message: string, data?: unknown, level: "info" | "warn" | "error" = "info") => {
  lastFmLogger[level](message, data ?? "");
  if (process.env.NODE_ENV !== "production") {
    console[level === "info" ? "log" : level](`[Last.fm] ${message}`, data ?? "");
  }
};

const API_URL = "https://ws.audioscrobbler.com/2.0/";

type Params = Record<string, string>;
type LastFmResult<T = any> = { ok: boolean; data?: T; error?: string; code?: number };

// The only error for which retrying a queued scrobble can never succeed.
const INVALID_PARAMETERS = 6;

const sign = (params: Params, secret: string) => {
  const base = Object.keys(params)
    .filter((k) => k !== "format" && k !== "callback")
    .sort()
    .map((k) => k + params[k])
    .join("");
  return crypto.createHash("md5").update(base + secret, "utf8").digest("hex");
};

async function call<T = any>(
  method: string,
  params: Params,
  opts: { signed?: boolean; write?: boolean; session?: boolean } = {},
): Promise<LastFmResult<T>> {
  const creds = await getLastFmCredentials();
  if (!creds.apiKey) return { ok: false, error: "Last.fm API key is not configured" };
  if ((opts.signed || opts.session) && !creds.apiSecret) {
    return { ok: false, error: "Last.fm API secret is not configured" };
  }
  if (opts.session && !creds.sessionKey) {
    return { ok: false, error: "Not connected to Last.fm" };
  }

  const all: Params = { ...params, method, api_key: creds.apiKey };
  if (opts.session) all.sk = creds.sessionKey!;
  if (opts.signed || opts.session) all.api_sig = sign(all, creds.apiSecret);
  all.format = "json";

  const body = new URLSearchParams(all);

  try {
    const res = opts.write
      ? await fetch(API_URL, {
          method: "POST",
          body,
          headers: { "User-Agent": `Wora/${app.getVersion()}` },
        })
      : await fetch(`${API_URL}?${body.toString()}`, {
          headers: { "User-Agent": `Wora/${app.getVersion()}` },
        });

    const data: any = await res.json().catch(() => ({}));
    if (data?.error) {
      return { ok: false, error: data.message || "Last.fm error", code: data.error };
    }
    if (!res.ok) return { ok: false, error: `HTTP ${res.status}`, code: res.status };
    return { ok: true, data };
  } catch (error: any) {
    return { ok: false, error: error?.message || "Network error" };
  }
}

/* ------------------------------------------------------------------------ */
/* Offline scrobble queue                                                    */
/* ------------------------------------------------------------------------ */

type PendingScrobble = {
  artist: string;
  track: string;
  album?: string;
  albumArtist?: string;
  duration?: string;
  trackNumber?: string;
  timestamp: string;
};

const QUEUE_FILE = path.join(app.getPath("userData"), "lastfm-scrobble-queue.json");
const MAX_QUEUE = 2000;

const readQueue = (): PendingScrobble[] => {
  try {
    return JSON.parse(fs.readFileSync(QUEUE_FILE, "utf8"));
  } catch {
    return [];
  }
};

const writeQueue = (q: PendingScrobble[]) => {
  try {
    fs.writeFileSync(QUEUE_FILE, JSON.stringify(q.slice(-MAX_QUEUE)));
  } catch (err) {
    log("Failed to persist scrobble queue", err, "error");
  }
};

let flushing = false;

/** Submit queued scrobbles in batches of up to 50 (Last.fm's limit). */
async function flushQueue() {
  if (flushing) return;
  flushing = true;
  try {
    let queue = readQueue();
    while (queue.length) {
      const batch = queue.slice(0, 50);
      const params: Params = {};
      batch.forEach((s, i) => {
        params[`artist[${i}]`] = s.artist;
        params[`track[${i}]`] = s.track;
        params[`timestamp[${i}]`] = s.timestamp;
        if (s.album) params[`album[${i}]`] = s.album;
        if (s.albumArtist) params[`albumArtist[${i}]`] = s.albumArtist;
        if (s.duration) params[`duration[${i}]`] = s.duration;
        if (s.trackNumber) params[`trackNumber[${i}]`] = s.trackNumber;
      });

      const res = await call("track.scrobble", params, { session: true, write: true });
      if (!res.ok && res.code !== INVALID_PARAMETERS) {
        // Offline, Last.fm down, or a credentials problem the user can fix:
        // keep everything for later.
        log("Scrobble batch deferred", res.error, "warn");
        break;
      }
      if (!res.ok) log("Scrobble batch rejected as invalid; dropping", res.error, "error");

      queue = queue.slice(batch.length);
      writeQueue(queue);
    }
  } finally {
    flushing = false;
  }
}

/* ------------------------------------------------------------------------ */
/* IPC                                                                       */
/* ------------------------------------------------------------------------ */

const broadcastSettingsChanged = () => {
  for (const win of BrowserWindow.getAllWindows()) {
    win.webContents.send("lastFmSettingsChanged");
  }
};

const toResponse = <T>(res: LastFmResult<T>, pick: (d: T) => object) =>
  res.ok ? { success: true, ...pick(res.data) } : { success: false, error: res.error };

export const initializeLastFmHandlers = () => {
  ipcMain.on("lastfm:log", (_, data) => {
    const { level, message } = data || {};
    if (!message) return;
    log(String(message), undefined, level === "error" || level === "warn" ? level : "info");
  });

  // Step 1 of web auth: get a request token and send the user to approve it.
  ipcMain.handle("lastfm:startAuth", async () => {
    const res = await call<{ token: string }>("auth.getToken", {}, { signed: true });
    if (!res.ok) return { success: false, error: res.error };

    const { apiKey } = await getLastFmCredentials();
    const url = `https://www.last.fm/api/auth/?api_key=${encodeURIComponent(apiKey)}&token=${encodeURIComponent(res.data.token)}`;
    await shell.openExternal(url);
    return { success: true, token: res.data.token };
  });

  // Step 2: exchange the approved token for a session. Returns
  // { pending: true } while the user hasn't approved yet.
  ipcMain.handle("lastfm:completeAuth", async (_, token: string) => {
    if (!token) return { success: false, error: "Missing token" };
    const res = await call<{ session: { name: string; key: string } }>(
      "auth.getSession",
      { token },
      { signed: true },
    );
    if (!res.ok) {
      // 14 = token not yet authorised, 15 = token expired
      if (res.code === 14) return { success: false, pending: true };
      return { success: false, error: res.error };
    }

    await updateLastFmSettings({
      lastFmUsername: res.data.session.name,
      lastFmSessionKey: res.data.session.key,
      enableLastFm: true,
    });
    log(`Connected as ${res.data.session.name}`);
    broadcastSettingsChanged();
    flushQueue();
    return { success: true, username: res.data.session.name };
  });

  ipcMain.handle("lastfm:logout", async () => {
    await updateLastFmSettings({
      lastFmUsername: null,
      lastFmSessionKey: null,
      enableLastFm: false,
    });
    broadcastSettingsChanged();
    return { success: true };
  });

  ipcMain.handle("lastfm:updateNowPlaying", async (_, data) => {
    const { artist, track, album, albumArtist, duration, trackNumber } = data || {};
    if (!artist || !track) return { success: false, error: "Missing artist or track" };
    if (!(await getLastFmSettings()).enableLastFm) return { success: false, error: "Disabled" };

    const params: Params = { artist, track };
    if (album) params.album = album;
    if (albumArtist) params.albumArtist = albumArtist;
    if (duration) params.duration = String(duration);
    if (trackNumber) params.trackNumber = String(trackNumber);

    const res = await call("track.updateNowPlaying", params, { session: true, write: true });
    if (!res.ok) log("updateNowPlaying failed", res.error, "warn");
    return toResponse(res, () => ({}));
  });

  // Scrobbles are queued first, then flushed, so nothing is lost offline.
  ipcMain.handle("lastfm:scrobbleTrack", async (_, data) => {
    const { artist, track, album, albumArtist, duration, trackNumber, timestamp } = data || {};
    if (!artist || !track) return { success: false, error: "Missing artist or track" };
    if (!(await getLastFmSettings()).enableLastFm) return { success: false, error: "Disabled" };

    const queue = readQueue();
    queue.push({
      artist,
      track,
      album: album || undefined,
      albumArtist: albumArtist || undefined,
      duration: duration ? String(duration) : undefined,
      trackNumber: trackNumber ? String(trackNumber) : undefined,
      timestamp: String(timestamp || Math.floor(Date.now() / 1000)),
    });
    writeQueue(queue);

    await flushQueue();
    const pending = readQueue().length;
    return { success: true, queued: pending > 0, pending };
  });

  ipcMain.handle("lastfm:getUserInfo", async () => {
    const { username } = await getLastFmCredentials();
    if (!username) return { success: false, error: "Not connected" };
    const res = await call<{ user: any }>("user.getInfo", { user: username });
    return toResponse(res, (d) => ({ user: d.user }));
  });

  ipcMain.handle("lastfm:getTrackInfo", async (_, artist: string, track: string) => {
    if (!artist || !track) return { success: false, error: "Artist and track are required" };
    const { username } = await getLastFmCredentials();
    const params: Params = { artist, track, autocorrect: "1" };
    if (username) params.username = username;
    const res = await call<{ track: any }>("track.getInfo", params);
    return toResponse(res, (d) => ({ track: d.track }));
  });

  ipcMain.handle("lastfm:getArtistInfo", async (_, artist: string) => {
    if (!artist) return { success: false, error: "Artist name is required" };
    const res = await call<{ artist: any }>("artist.getInfo", { artist, autocorrect: "1" });
    return toResponse(res, (d) => ({ artist: d.artist }));
  });

  ipcMain.handle("lastfm:getArtistTopTracks", async (_, artist: string) => {
    if (!artist) return { success: false, error: "Artist name is required" };
    const res = await call<{ toptracks: any }>("artist.getTopTracks", {
      artist,
      limit: "10",
      autocorrect: "1",
    });
    return toResponse(res, (d) => ({ toptracks: d.toptracks }));
  });

  ipcMain.handle("lastfm:getSimilarArtists", async (_, artist: string) => {
    if (!artist) return { success: false, error: "Artist name is required" };
    const res = await call<{ similarartists: any }>("artist.getSimilar", {
      artist,
      limit: "6",
      autocorrect: "1",
    });
    return toResponse(res, (d) => ({ similarartists: d.similarartists }));
  });

  ipcMain.handle("lastfm:loveTrack", async (_, data) => {
    const { artist, track, love } = data || {};
    if (!artist || !track) return { success: false, error: "Missing artist or track" };
    const res = await call(love ? "track.love" : "track.unlove", { artist, track }, {
      session: true,
      write: true,
    });
    return toResponse(res, () => ({}));
  });

  // Retry anything left over from a previous offline session.
  setTimeout(() => {
    getLastFmCredentials().then((c) => {
      if (c.sessionKey && readQueue().length) flushQueue();
    });
  }, 10_000);
};
