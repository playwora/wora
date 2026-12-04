import "./helpers/dev-userdata";
import path from "path";
import fs from "fs";
import { Readable } from "stream";
import {
  BrowserWindow,
  Menu,
  Tray,
  app,
  dialog,
  ipcMain,
  protocol,
  shell,
} from "electron";
import serve from "electron-serve";
import { parseFile } from "music-metadata";
import * as electronLog from "electron-log";
import { createWindow } from "./helpers";
import {
  addSongToPlaylist,
  addToFavourites,
  createPlaylist,
  deletePlaylist,
  getAlbumWithSongs,
  getAlbums,
  getAlbumsWithDuration,
  getAllArtists,
  getAllSongs,
  getAlbumsByFolders,
  getAlbumsWithoutCover,
  getArtistWithAlbums,
  getLastFmSettings,
  getLibraryStats,
  getPlaylistWithSongs,
  getPlaylists,
  getPublicSettings,
  getRandomLibraryItems,
  getSettings,
  getSongs,
  getSongsByIds,
  isSongFavorite,
  removeSongFromPlaylist,
  searchDB,
  searchSongs,
  setMusicFolder,
  updateLastFmSettings,
  updatePlaylist,
  updateSettings,
} from "./helpers/db/connectDB";
import { initDatabase } from "./helpers/db/createDB";
import { scanLibrary, setIgnoredPaths, type ScanProgress } from "./helpers/db/scanner";
import { initializeLastFmHandlers } from "./helpers/lastfm-service";
import { initializeDiscordRpc, setDiscordEnabled } from "./helpers/discord-rpc";
import { unifyArtistNames } from "./helpers/artist-names";
import { fillMissingCovers, readArtworkSettings, writeArtworkSettings } from "./helpers/cover-art";
import {
  applyImport,
  isInside,
  findSourceRoot,
  importHistory,
  keptTracks,
  trashLeftovers,
  lastImport,
  previewTarget,
  scanDownloads,
  undoLastImport,
  type ApplyAlbum,
} from "./helpers/importer";

electronLog.initialize();
electronLog.transports.file.level = "info";
Object.assign(console, electronLog.functions);
const logger = electronLog.default;

logger.info(`Wora starting up - ${new Date().toISOString()}`);
logger.info(
  `Electron ${process.versions.electron}, Chrome ${process.versions.chrome}, Node ${process.versions.node}, ${process.platform} ${process.arch}`,
);

const isProd = process.env.NODE_ENV === "production";

if (process.platform === "win32") {
  app.setAppUserModelId("com.hiaaryan.wora");
}

// Only one instance may own the database.
if (!app.requestSingleInstanceLock()) {
  app.quit();
  process.exit(0);
}

if (isProd) {
  serve({ directory: "app" });
}

// registerSchemesAsPrivileged replaces earlier registrations, so this must
// also re-declare the `app` scheme electron-serve registered above.
protocol.registerSchemesAsPrivileged([
  {
    scheme: "app",
    privileges: {
      standard: true,
      secure: true,
      allowServiceWorkers: true,
      supportFetchAPI: true,
      corsEnabled: true,
    },
  },
  {
    scheme: "wora",
    privileges: {
      secure: true,
      supportFetchAPI: true,
      stream: true, // required for <audio> range requests / seeking
      bypassCSP: true,
      corsEnabled: true,
    },
  },
]);

let mainWindow: BrowserWindow | null = null;
let tray: Tray | null = null;

const send = (channel: string, ...args: unknown[]) => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, ...args);
  }
};

/* ------------------------------------------------------------------------ */
/* Library scanning                                                          */
/* ------------------------------------------------------------------------ */

const dataCache = {
  libraryStats: null as Awaited<ReturnType<typeof getLibraryStats>> | null,
  randomItems: null as Awaited<ReturnType<typeof getRandomLibraryItems>> | null,
  lastUpdated: 0,
};
const CACHE_TTL = 5 * 60 * 1000;
const invalidateCache = () => {
  dataCache.lastUpdated = 0;
};

const runScan = async (musicFolder: string, force = false) => {
  if (!musicFolder || !fs.existsSync(musicFolder)) {
    logger.warn(`Music folder not found, skipping scan: ${musicFolder}`);
    send("library-scan-progress", { phase: "error", error: "Music folder not found" });
    return null;
  }
  const result = await scanLibrary(musicFolder, {
    force,
    onProgress: (p: ScanProgress) => send("library-scan-progress", p),
  });
  invalidateCache();
  send("library-updated", result);
  // Merge artists whose names are spelled differently in the tags. This may
  // ask MusicBrainz, so it runs after the library is already usable.
  unifyArtistNames((msg) => logger.info(msg))
    .then((r) => {
      if (r.merged.length) {
        invalidateCache();
        send("library-updated", result);
      }
    })
    .catch((err) => logger.error("Merging artist names failed:", err));
  return result;
};

/* ------------------------------------------------------------------------ */
/* wora:// protocol: serves local audio and artwork with range support      */
/* ------------------------------------------------------------------------ */

const MIME: Record<string, string> = {
  ".flac": "audio/flac",
  ".mp3": "audio/mpeg",
  ".mpeg": "audio/mpeg",
  ".opus": "audio/ogg",
  ".ogg": "audio/ogg",
  ".oga": "audio/ogg",
  ".wav": "audio/wav",
  ".aac": "audio/aac",
  ".caf": "audio/x-caf",
  ".m4a": "audio/mp4",
  ".m4b": "audio/mp4",
  ".mp4": "audio/mp4",
  ".weba": "audio/webm",
  ".webm": "audio/webm",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".bmp": "image/bmp",
};

let allowedRoots: string[] = [];

const refreshAllowedRoots = async () => {
  const s = await getSettings();
  setIgnoredPaths([readImportSettings().sourceOverride]);
  allowedRoots = [app.getPath("userData"), s?.musicFolder, readImportSettings().sourceOverride]
    .filter(Boolean)
    .map((p) => path.resolve(p as string));
};

const isAllowed = (filePath: string) => {
  const resolved = path.resolve(filePath);
  return allowedRoots.some(
    (root) => resolved === root || resolved.startsWith(root + path.sep),
  );
};

const registerWoraProtocol = () => {
  protocol.handle("wora", async (request) => {
    let filePath: string;
    try {
      filePath = decodeURIComponent(request.url.slice("wora://".length));
    } catch {
      return new Response("Bad request", { status: 400 });
    }
    // Tolerate legacy unencoded URLs like wora:///Users/... and trailing "/".
    if (filePath.length > 1 && filePath.endsWith("/")) filePath = filePath.slice(0, -1);

    if (!isAllowed(filePath)) {
      return new Response("Forbidden", { status: 403 });
    }

    let stat: fs.Stats;
    try {
      stat = await fs.promises.stat(filePath);
      if (!stat.isFile()) throw new Error("not a file");
    } catch {
      return new Response("Not found", { status: 404 });
    }

    const size = stat.size;
    const headers: Record<string, string> = {
      "Content-Type": MIME[path.extname(filePath).toLowerCase()] || "application/octet-stream",
      "Accept-Ranges": "bytes",
      "Cache-Control": "no-cache",
      // Audio elements load with crossOrigin="anonymous" so the equalizer
      // (Web Audio) may read their samples; app:// and dev origins differ.
      "Access-Control-Allow-Origin": "*",
    };

    const range = request.headers.get("range");
    const match = range && /bytes=(\d*)-(\d*)/.exec(range);
    if (match && (match[1] || match[2])) {
      let start: number;
      let end: number;
      if (match[1]) {
        start = parseInt(match[1], 10);
        end = match[2] ? Math.min(parseInt(match[2], 10), size - 1) : size - 1;
      } else {
        // Suffix range: last N bytes
        start = Math.max(0, size - parseInt(match[2], 10));
        end = size - 1;
      }
      if (start > end || start >= size) {
        return new Response(null, {
          status: 416,
          headers: { "Content-Range": `bytes */${size}` },
        });
      }
      const stream = fs.createReadStream(filePath, { start, end });
      return new Response(Readable.toWeb(stream) as ReadableStream, {
        status: 206,
        headers: {
          ...headers,
          "Content-Range": `bytes ${start}-${end}/${size}`,
          "Content-Length": String(end - start + 1),
        },
      });
    }

    const stream = fs.createReadStream(filePath);
    return new Response(Readable.toWeb(stream) as ReadableStream, {
      status: 200,
      headers: { ...headers, "Content-Length": String(size) },
    });
  });
};

/* ------------------------------------------------------------------------ */
/* Lyrics                                                                    */
/* ------------------------------------------------------------------------ */

const formatLrcTime = (ms: number) => {
  const total = ms / 1000;
  const m = Math.floor(total / 60);
  const s = (total % 60).toFixed(2).padStart(5, "0");
  return `${String(m).padStart(2, "0")}:${s}`;
};

/** Embedded lyrics (any music-metadata version) or a sidecar .lrc/.txt. */
const findLocalLyrics = async (file: string, common: any): Promise<string | null> => {
  const embedded = common?.lyrics;
  if (Array.isArray(embedded) && embedded.length) {
    for (const entry of embedded) {
      if (typeof entry === "string" && entry.trim()) return entry;
      if (entry && typeof entry === "object") {
        if (Array.isArray(entry.syncText) && entry.syncText.length) {
          return entry.syncText
            .filter((l: any) => typeof l.timestamp === "number")
            .map((l: any) => `[${formatLrcTime(l.timestamp)}] ${l.text ?? ""}`)
            .join("\n");
        }
        if (typeof entry.text === "string" && entry.text.trim()) return entry.text;
      }
    }
  }

  const base = file.slice(0, file.length - path.extname(file).length);
  for (const ext of [".lrc", ".LRC", ".txt"]) {
    try {
      const text = await fs.promises.readFile(base + ext, "utf8");
      if (text.trim()) return text;
    } catch {
      // not present
    }
  }
  return null;
};

/* ------------------------------------------------------------------------ */
/* App lifecycle                                                             */
/* ------------------------------------------------------------------------ */

app.on("second-instance", () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});

app.on("window-all-closed", () => {
  app.quit();
});

(async () => {
  await app.whenReady();

  await initDatabase();
  await refreshAllowedRoots();
  const settings = await getSettings();

  registerWoraProtocol();
  initializeLastFmHandlers();
  initializeDiscordRpc(settings?.enableDiscordRpc !== false);

  mainWindow = createWindow("main", {
    width: 1500,
    height: 900,
    minWidth: 1100,
    minHeight: 700,
    titleBarStyle: "hidden",
    trafficLightPosition: { x: 20, y: 20 },
    transparent: true,
    frame: false,
    icon: path.join(__dirname, "resources/icon.icns"),
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      backgroundThrottling: false,
    },
  });

  // Open external links in the user's browser, not inside Wora.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });

  // The window is transparent, so a page that fails to load leaves nothing
  // visible but the traffic lights. Fall back to Home instead.
  mainWindow.webContents.on("did-fail-load", (_e, code, description, url, isMainFrame) => {
    if (!isMainFrame || code === -3 /* ERR_ABORTED: superseded navigation */) return;
    logger.error(`Failed to load ${url}: ${description} (${code}); returning to home`);
    const home = isProd ? "app://./home" : `http://localhost:${process.argv[2]}/home`;
    if (!url.startsWith(home)) mainWindow?.loadURL(home);
  });

  const page = settings?.musicFolder ? "home" : "setup";
  if (isProd) {
    await mainWindow.loadURL(`app://./${page}`);
  } else {
    const port = process.argv[2];
    await mainWindow.loadURL(`http://localhost:${port}/${page}`);
  }

  setupTray();

  // Bring the library up to date in the background once the UI is showing.
  if (settings?.musicFolder) {
    setTimeout(() => {
      runScan(settings.musicFolder).catch((err) =>
        logger.error("Error scanning music library:", err),
      );
    }, 1000);
  }
})();

const setupTray = () => {
  const trayIconPath = !isProd
    ? path.join(__dirname, "../renderer/public/assets/TrayTemplate.png")
    : path.join(__dirname, "../app/assets/TrayTemplate.png");
  tray = new Tray(trayIconPath);
  tray.setToolTip("Wora");
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: "About", role: "about" },
      { type: "separator" },
      { label: "Play / Pause", click: () => send("media-control", "play-pause") },
      { label: "Next", click: () => send("media-control", "next") },
      { label: "Previous", click: () => send("media-control", "previous") },
      { type: "separator" },
      { label: "Quit", role: "quit", accelerator: "CmdOrCtrl+Q" },
    ]),
  );
};

/* ------------------------------------------------------------------------ */
/* IPC: window                                                               */
/* ------------------------------------------------------------------------ */

ipcMain.on("quitApp", () => app.quit());
ipcMain.on("minimizeWindow", () => mainWindow?.minimize());
ipcMain.on("maximizeWindow", (_, isMaximized: boolean) => {
  if (isMaximized) mainWindow?.maximize();
  else mainWindow?.unmaximize();
});

ipcMain.handle("getActionsData", async () => ({
  isNotMac: process.platform !== "darwin",
  appVersion: app.getVersion(),
}));

// Page state reset handlers (renderer -> main -> renderer broadcast)
for (const [from, to] of [
  ["resetAlbumsPageState", "resetAlbumsState"],
  ["resetSongsPageState", "resetSongsState"],
  ["resetPlaylistsPageState", "resetPlaylistsState"],
  ["resetHomePageState", "resetHomeState"],
]) {
  ipcMain.on(from, () => send(to));
}

/* ------------------------------------------------------------------------ */
/* IPC: library                                                              */
/* ------------------------------------------------------------------------ */

ipcMain.handle("rescanLibrary", async (_, force?: boolean) => {
  const s = await getSettings();
  const result = await runScan(s?.musicFolder, !!force);
  return result;
});

ipcMain.handle("scanLibrary", async () => {
  const result = await dialog.showOpenDialog({
    properties: ["openDirectory", "createDirectory"],
  });
  if (result.canceled || !result.filePaths[0]) return { canceled: true };

  const folder = result.filePaths[0];
  await setMusicFolder(folder);
  await refreshAllowedRoots();
  // Scan in the background; progress is reported via library-scan-progress.
  runScan(folder).catch((err) => logger.error("Error scanning music library:", err));
  return { canceled: false, musicFolder: folder };
});

ipcMain.handle("getLibraryStats", async () => {
  if (dataCache.libraryStats && Date.now() - dataCache.lastUpdated < CACHE_TTL) {
    return dataCache.libraryStats;
  }
  dataCache.libraryStats = await getLibraryStats();
  dataCache.lastUpdated = Date.now();
  return dataCache.libraryStats;
});

ipcMain.handle("getRandomLibraryItems", async () => {
  if (dataCache.randomItems && Date.now() - dataCache.lastUpdated < CACHE_TTL) {
    return dataCache.randomItems;
  }
  dataCache.randomItems = await getRandomLibraryItems();
  dataCache.lastUpdated = Date.now();
  return dataCache.randomItems;
});

ipcMain.handle("getAlbums", (_, page) => getAlbums(page));
ipcMain.handle("getAlbumsWithDuration", (_, page: number = 1) => getAlbumsWithDuration(page));
ipcMain.handle("getAlbumWithSongs", (_, id: number) => getAlbumWithSongs(id));
ipcMain.handle("getSongs", (_, page: number = 1) => getSongs(page));
ipcMain.handle("getAllSongs", () => getAllSongs());
ipcMain.handle("getSongsByIds", (_, ids: number[]) => getSongsByIds(ids));
ipcMain.handle("search", (_, query: string) => searchDB(query));
ipcMain.handle("searchSongs", (_, query: string) => searchSongs(query));
ipcMain.handle("getArtistWithAlbums", (_, artist: string) => getArtistWithAlbums(artist));
ipcMain.handle("getAllArtists", () => getAllArtists());

ipcMain.handle("getSongMetadata", async (_, file: string) => {
  const [metadata, favourite] = await Promise.all([
    parseFile(file, { skipPostHeaders: true, skipCovers: true, duration: true }),
    isSongFavorite(file),
  ]);
  const lyrics = await findLocalLyrics(file, metadata.common);
  // `native` holds raw tag frames and can be large; the renderer doesn't use it.
  const { native: _native, ...rest } = metadata as any;
  return { metadata: rest, favourite, lyrics };
});

/* ------------------------------------------------------------------------ */
/* IPC: playlists & favourites                                               */
/* ------------------------------------------------------------------------ */

ipcMain.handle("getAllPlaylists", () => getPlaylists());
ipcMain.handle("getPlaylistWithSongs", (_, id: number) => getPlaylistWithSongs(id));

ipcMain.handle("addToFavourites", async (_, id: number) => addToFavourites(id));
// Legacy fire-and-forget channel
ipcMain.on("addToFavourites", (_, id: number) => {
  addToFavourites(id).catch((err) => logger.error("addToFavourites failed:", err));
});

ipcMain.handle("createPlaylist", async (_, data) => {
  const playlist = await createPlaylist(data);
  invalidateCache();
  return playlist;
});

ipcMain.handle("deletePlaylist", async (_, data: { id: number }) => {
  const result = await deletePlaylist(data);
  invalidateCache();
  return result;
});

ipcMain.handle("updatePlaylist", async (_, data) => {
  const playlist = await updatePlaylist(data);
  invalidateCache();
  return playlist;
});

ipcMain.handle("addSongToPlaylist", async (_, data) => {
  const added = await addSongToPlaylist(data.playlistId, data.songId);
  invalidateCache();
  return added;
});

ipcMain.handle("removeSongFromPlaylist", async (_, data) => {
  const removed = await removeSongFromPlaylist(data.playlistId, data.songId);
  invalidateCache();
  return removed;
});

/* ------------------------------------------------------------------------ */
/* IPC: importing downloads into the library                                 */
/* ------------------------------------------------------------------------ */

type ImportSettings = { sourceOverride?: string | null };
const IMPORT_SETTINGS_FILE = () => path.join(app.getPath("userData"), "import-settings.json");

function readImportSettings(): ImportSettings {
  try {
    return JSON.parse(fs.readFileSync(IMPORT_SETTINGS_FILE(), "utf8"));
  } catch {
    return {};
  }
}

const importContext = async () => {
  const s = await getSettings();
  const musicFolder = s?.musicFolder;
  const sourceRoot = musicFolder
    ? await findSourceRoot(musicFolder, readImportSettings().sourceOverride)
    : null;
  return { musicFolder, sourceRoot };
};

ipcMain.handle("importer:scan", async () => {
  const { musicFolder, sourceRoot } = await importContext();
  const result = await scanDownloads(sourceRoot);
  const albums = await Promise.all(
    result.albums.map(async (a) => ({
      ...a,
      target: await previewTarget(musicFolder, { ...a, tracks: keptTracks(a) }),
    })),
  );

  // Two downloads of the same album (e.g. from different peers) would write
  // the same files; flag them so the user picks one.
  const owners = new Map<string, number[]>();
  albums.forEach((a, i) =>
    a.target.files.forEach((f) => {
      const key = f.target.toLowerCase();
      owners.set(key, [...(owners.get(key) || []), i]);
    }),
  );
  albums.forEach((a, i) => {
    const others = new Set<number>();
    a.target.files.forEach((f) =>
      owners.get(f.target.toLowerCase())!.forEach((j) => j !== i && others.add(j)),
    );
    if (others.size) {
      const from = [...others]
        .flatMap((j) => albums[j].sourceFolders)
        .map((f) => path.relative(result.sourceRoot!, f))
        .join(", ");
      a.warnings.push(`Another download (${from}) would create the same files. Import only one of them.`);
    }
  });
  return { ...result, musicFolder, albums, lastImport: lastImport() };
});

ipcMain.handle("importer:history", async (_, limit?: number) => {
  const { musicFolder, sourceRoot } = await importContext();
  const items = importHistory(Math.min(Math.max(limit || 10, 1), 100));
  const albums = getAlbumsByFolders(items.map((i) => i.folder));
  const byFolder = new Map(albums.map((a) => [a.dir.replace(/\/$/, ""), a]));
  return items.map((i) => {
    const lib = i.folder ? byFolder.get(i.folder) : undefined;
    return {
      ...i,
      albumId: lib?.id ?? null,
      cover: lib?.cover ?? null,
      folderRel: i.folder && musicFolder ? path.relative(musicFolder, i.folder) : i.folder,
      sourcesRel: (i.sources || []).map(
        (s) => (sourceRoot ? path.relative(sourceRoot, s) : s) || "top of downloads folder",
      ),
    };
  });
});

// Reveal an imported album folder in Finder / Explorer (library paths only).
ipcMain.handle("importer:reveal", async (_, folder: string) => {
  const { musicFolder } = await importContext();
  if (!musicFolder || !folder) return false;
  const resolved = path.resolve(folder);
  if (!resolved.startsWith(path.resolve(musicFolder) + path.sep) || !fs.existsSync(resolved)) {
    return false;
  }
  shell.showItemInFolder(resolved);
  return true;
});

ipcMain.handle("importer:preview", async (_, album) => {
  const { musicFolder } = await importContext();
  return previewTarget(musicFolder, album);
});

ipcMain.handle("importer:apply", async (_, albums: ApplyAlbum[]) => {
  const { musicFolder, sourceRoot } = await importContext();
  if (!musicFolder || !sourceRoot) throw new Error("No downloads folder found");
  const result = await applyImport(musicFolder, sourceRoot, albums || []);
  if (result.moved) {
    (async () => {
      // Albums that arrived without any art: look them up before rescanning,
      // so the cover is there when the album first shows up.
      if (readArtworkSettings().onlineLookup) {
        const looked = await fillMissingCovers(
          result.albums.map((a) => ({ ...a, folder: path.join(musicFolder, a.folder) })),
        );
        for (const r of looked) {
          if (r.status === "saved") logger.info(`Downloaded cover art for ${r.artist} - ${r.album}`);
          if (r.status === "not-found") logger.info(`No cover art found online for ${r.artist} - ${r.album}`);
          if (r.status === "error") logger.warn(`Cover art lookup failed for ${r.artist} - ${r.album}: ${r.error}`);
        }
      }
      await runScan(musicFolder);
    })().catch((err) => logger.error("Rescan after import failed:", err));
  }
  logger.info(`Imported ${result.moved} files into ${result.albums.length} album folder(s)`);
  return result;
});

ipcMain.handle("importer:undo", async () => {
  const { musicFolder } = await importContext();
  const result = await undoLastImport();
  if (result.restored && musicFolder) {
    runScan(musicFolder).catch((err) => logger.error("Rescan after undo failed:", err));
  }
  return { ...result, lastImport: lastImport() };
});

ipcMain.handle("importer:cleanLeftovers", async (_, folders: string[]) => {
  const { sourceRoot } = await importContext();
  if (!sourceRoot) return 0;
  return trashLeftovers(sourceRoot, Array.isArray(folders) ? folders : []);
});

/* Album art ------------------------------------------------------------- */

ipcMain.handle("artwork:getSettings", () => readArtworkSettings());

ipcMain.handle("artwork:setSettings", (_, next: { onlineLookup?: boolean }) => {
  const s = { ...readArtworkSettings(), onlineLookup: next?.onlineLookup !== false };
  writeArtworkSettings(s);
  return s;
});

let coverSearch: Promise<unknown> | null = null;

/** Look up art online for every album in the library that has none. */
ipcMain.handle("artwork:findMissing", async () => {
  if (coverSearch) return { busy: true };
  const s = await getSettings();
  const musicFolder = s?.musicFolder;
  if (!musicFolder) return { busy: false, results: [] };
  const run = (async () => {
    // Pick up images already sitting in album folders first.
    await runScan(musicFolder);
    const missing = getAlbumsWithoutCover().filter((a) => a.folder && isInside(a.folder, musicFolder));
    // One lookup per folder (multi-disc albums share theirs via the parent).
    const albumFolder = (f: string) => (/^(cd|disc|disk)\s*\d+/i.test(path.basename(f)) ? path.dirname(f) : f);
    const byFolder = new Map(
      missing.map((a) => [albumFolder(a.folder!), { artist: a.artist, album: a.name, folder: albumFolder(a.folder!) }]),
    );
    const results = await fillMissingCovers([...byFolder.values()], (done, total) =>
      send("artwork-progress", { done, total }),
    );
    if (results.some((r) => r.status === "saved")) await runScan(musicFolder);
    return results;
  })();
  coverSearch = run;
  try {
    return { busy: false, results: await run };
  } finally {
    coverSearch = null;
  }
});

ipcMain.handle("importer:chooseSource", async (_, reset?: boolean) => {
  let sourceOverride: string | null = null;
  if (!reset) {
    const res = await dialog.showOpenDialog({ properties: ["openDirectory"] });
    if (res.canceled || !res.filePaths[0]) return { canceled: true };
    sourceOverride = res.filePaths[0];
  }
  fs.writeFileSync(IMPORT_SETTINGS_FILE(), JSON.stringify({ sourceOverride }));
  await refreshAllowedRoots();
  return { canceled: false, sourceOverride };
});

/* ------------------------------------------------------------------------ */
/* IPC: settings                                                             */
/* ------------------------------------------------------------------------ */

ipcMain.handle("getSettings", () => getPublicSettings());

ipcMain.handle("updateSettings", async (_, data) => {
  const ok = await updateSettings(data);
  if (data?.enableDiscordRpc !== undefined) setDiscordEnabled(!!data.enableDiscordRpc);
  const fresh = await getPublicSettings();
  send("confirmSettingsUpdate", fresh);
  return ok;
});

const IMAGE_UPLOAD_EXTS = new Set([".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp"]);

const saveUpload = (subdir: string, prefix: string, file: { name: string; data: number[] }) => {
  const ext = path.extname(file?.name || "").toLowerCase();
  if (!IMAGE_UPLOAD_EXTS.has(ext)) throw new Error("Unsupported image type");

  const dir = path.join(app.getPath("userData"), "utilities/uploads", subdir);
  fs.mkdirSync(dir, { recursive: true });
  const filePath = path.join(dir, `${prefix}_${Date.now()}${ext}`);
  fs.writeFileSync(filePath, Buffer.from(file.data));
  return filePath;
};

ipcMain.handle("uploadProfilePicture", (_, file) => saveUpload("profile", "profile", file));
ipcMain.handle("uploadPlaylistCover", (_, file) => saveUpload("playlists", "playlists", file));

ipcMain.handle("getLastFmSettings", async () => {
  try {
    const s = await getLastFmSettings();
    // The session key never leaves the main process.
    const { lastFmSessionKey, ...rest } = s;
    return { ...rest, lastFmConnected: !!lastFmSessionKey };
  } catch (error) {
    logger.error("Error in getLastFmSettings:", error);
    return {
      lastFmUsername: null,
      lastFmConnected: false,
      enableLastFm: false,
      scrobbleThreshold: 50,
      lastFmApiKey: null,
      hasLastFmApiSecret: false,
    };
  }
});

ipcMain.handle("updateLastFmSettings", async (_, data) => {
  // The renderer may only change preferences and API credentials; the
  // session is managed by the auth flow in lastfm-service.
  const { lastFmSessionKey: _ignored, ...allowed } = data || {};
  const ok = await updateLastFmSettings(allowed);
  send("lastFmSettingsChanged");
  return ok;
});
