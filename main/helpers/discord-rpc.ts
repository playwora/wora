import { app, ipcMain } from "electron";
import fs from "fs";
import path from "path";
import { Client } from "@xhayper/discord-rpc";

/*
 * Discord Rich Presence. Off entirely when disabled in Settings: no Discord
 * connection attempts and no cover-art lookups.
 */

const CLIENT_ID = "1243707416588320800";
const LOGIN_RETRY_MS = 60_000;

let enabled = false;
let client: Client | null = null;
let connecting: Promise<Client | null> | null = null;
let nextLoginAttempt = 0;

const ensureClient = async (): Promise<Client | null> => {
  if (!enabled) return null;
  if (client?.isConnected) return client;
  if (Date.now() < nextLoginAttempt) return null;
  if (connecting) return connecting;

  connecting = (async () => {
    try {
      client = client ?? new Client({ clientId: CLIENT_ID });
      await client.login();
      return client;
    } catch {
      // Discord isn't running; don't retry on every track change.
      nextLoginAttempt = Date.now() + LOGIN_RETRY_MS;
      return null;
    } finally {
      connecting = null;
    }
  })();
  return connecting;
};

export const setDiscordEnabled = (value: boolean) => {
  enabled = value;
  if (!enabled && client) {
    const c = client;
    client = null;
    c.user?.clearActivity().catch(() => undefined);
    c.destroy().catch(() => undefined);
  }
  if (enabled) nextLoginAttempt = 0;
};

/* ------------------------------------------------------------------------ */
/* Cover art lookup (MusicBrainz / Cover Art Archive), cached on disk        */
/* ------------------------------------------------------------------------ */

const CACHE_FILE = path.join(app.getPath("userData"), "discord-cover-cache.json");
let coverCache: Record<string, string | null> | null = null;
let lastMbRequest = 0;
let mbQueue: Promise<unknown> = Promise.resolve();

const loadCache = () => {
  if (coverCache) return coverCache;
  try {
    coverCache = JSON.parse(fs.readFileSync(CACHE_FILE, "utf8"));
  } catch {
    coverCache = {};
  }
  return coverCache!;
};

const saveCache = () => {
  try {
    fs.writeFileSync(CACHE_FILE, JSON.stringify(coverCache));
  } catch {
    // non-critical
  }
};

const userAgent = () => `Wora/${app.getVersion()} ( https://github.com/playwora/wora )`;

const lookupCover = async (artist: string, album: string): Promise<string | null> => {
  const cache = loadCache();
  const key = `${artist}\u0000${album}`.toLowerCase();
  if (key in cache) return cache[key];

  // MusicBrainz allows ~1 request/second per client.
  const run = mbQueue.then(async () => {
    const wait = lastMbRequest + 1100 - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    lastMbRequest = Date.now();

    const terms = [
      artist && artist !== "Various Artists" && artist !== "Unknown Artist"
        ? `artist:"${artist.replace(/"/g, '\\"')}"`
        : "",
      album && album !== "Unknown Album" ? `release:"${album.replace(/"/g, '\\"')}"` : "",
    ]
      .filter(Boolean)
      .join(" ");
    if (!terms) return null;

    try {
      const url = `https://musicbrainz.org/ws/2/release?fmt=json&limit=3&query=${encodeURIComponent(terms)}`;
      const res = await fetch(url, { headers: { "User-Agent": userAgent() } });
      if (!res.ok) return undefined; // transient; don't cache
      const data: any = await res.json();
      for (const release of data.releases || []) {
        const coverUrl = `https://coverartarchive.org/release/${release.id}/front-250`;
        const head = await fetch(coverUrl, { method: "HEAD", redirect: "follow" });
        if (head.ok) return coverUrl;
      }
      return null;
    } catch {
      return undefined;
    }
  });
  mbQueue = run.catch(() => undefined);

  const result = await run;
  if (result !== undefined) {
    cache[key] = result;
    saveCache();
  }
  return result ?? null;
};

/* ------------------------------------------------------------------------ */

type RpcState = {
  playing: boolean;
  details?: string;
  state?: string;
  album?: string;
  albumArtist?: string;
  seek?: number;
  duration?: number;
};

let lastStateId = 0;

const applyState = async (data: RpcState) => {
  const stateId = ++lastStateId;
  const c = await ensureClient();
  if (!c || stateId !== lastStateId) return;

  if (!data?.playing || !data.details) {
    await c.user?.clearActivity().catch(() => undefined);
    return;
  }

  const cover = await lookupCover(data.albumArtist || data.state || "", data.album || "");
  if (stateId !== lastStateId) return;

  let startTimestamp: number | undefined;
  let endTimestamp: number | undefined;
  if (data.duration) {
    const now = Date.now();
    const seek = data.seek || 0;
    startTimestamp = now - seek * 1000;
    endTimestamp = now + (data.duration - seek) * 1000;
  }

  await c.user
    ?.setActivity({
      type: 2, // "Listening to"
      details: data.details.slice(0, 128),
      state: (data.state || "Unknown Artist").slice(0, 128),
      largeImageKey: cover || "logo",
      largeImageText: data.album?.slice(0, 128),
      startTimestamp,
      endTimestamp,
      instance: false,
    })
    .catch(() => undefined);
};

export const initializeDiscordRpc = (initiallyEnabled: boolean) => {
  enabled = initiallyEnabled;
  ipcMain.on("set-rpc-state", (_, data: RpcState) => {
    if (!enabled) return;
    applyState(data).catch(() => undefined);
  });
};
