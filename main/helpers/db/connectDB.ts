import { and, asc, eq, exists, inArray, isNotNull, isNull, or, sql } from "drizzle-orm";
import { BetterSQLite3Database, drizzle } from "drizzle-orm/better-sqlite3";
import fs from "fs";
import path from "path";
import { app } from "electron";
import * as schema from "./schema";
import { albums, playlistSongs, playlists, settings, songs } from "./schema";
import { sqlite } from "./createDB";

export const db: BetterSQLite3Database<typeof schema> = drizzle(sqlite, {
  schema,
});

export const FAVOURITES_PLAYLIST_ID = 1;

const UPLOADS_DIR = path.join(app.getPath("userData"), "utilities/uploads");

/* ------------------------------------------------------------------------ */
/* Shared query fragments                                                    */
/* ------------------------------------------------------------------------ */

// Album track order: disc, then track number, then file name as tiebreaker.
const trackOrder = (s: { discNumber: any; trackNumber: any; filePath: any }) => [
  asc(sql`coalesce(${s.discNumber}, 1)`),
  asc(sql`coalesce(${s.trackNumber}, 100000)`),
  asc(s.filePath),
];

const albumDuration = sql<number>`(SELECT COALESCE(SUM(${songs.duration}), 0) FROM ${songs} WHERE ${songs.albumId} = ${albums.id})`;

const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);
const likeTerm = (query: string) => `%${escapeLike(query.trim())}%`;
const likeCI = (column: any, term: string) =>
  sql`${column} LIKE ${term} ESCAPE '\\'`;

/* ------------------------------------------------------------------------ */
/* Settings                                                                  */
/* ------------------------------------------------------------------------ */

export const getSettings = async () => {
  const rows = await db.select().from(settings).limit(1);
  return rows[0];
};

/** Settings safe to hand to the renderer (no secrets). */
export const getPublicSettings = async () => {
  const s = await getSettings();
  if (!s) return s;
  const { lastFmApiSecret, lastFmSessionKey, ...rest } = s;
  return {
    ...rest,
    hasLastFmApiSecret: !!lastFmApiSecret,
    lastFmConnected: !!lastFmSessionKey,
  };
};

export const updateSettings = async (data: {
  name?: string;
  profilePicture?: string | null;
  enableDiscordRpc?: boolean;
}) => {
  const current = await getSettings();
  if (!current) return false;

  const patch: Partial<typeof settings.$inferInsert> = {};
  if (data.name !== undefined) patch.name = data.name;
  if (data.enableDiscordRpc !== undefined) patch.enableDiscordRpc = data.enableDiscordRpc;

  if (data.profilePicture !== undefined && data.profilePicture !== current.profilePicture) {
    patch.profilePicture = data.profilePicture;
    // Only delete the old picture when it is actually being replaced, and
    // only if it lives in our own uploads folder.
    const old = current.profilePicture;
    if (old && path.resolve(old).startsWith(UPLOADS_DIR + path.sep)) {
      fs.promises.unlink(old).catch((err) =>
        console.error("Error deleting old profile picture:", err),
      );
    }
  }

  if (Object.keys(patch).length) {
    await db.update(settings).set(patch).where(eq(settings.id, current.id));
  }
  return true;
};

/**
 * Make sure the settings row and the Favourites playlist exist and point the
 * library at `musicFolder`. Scanning is done separately by scanner.ts.
 */
export const setMusicFolder = async (musicFolder: string) => {
  const fav = await db
    .select()
    .from(playlists)
    .where(eq(playlists.id, FAVOURITES_PLAYLIST_ID));
  if (!fav[0]) {
    await db.insert(playlists).values({
      id: FAVOURITES_PLAYLIST_ID,
      name: "Favourites",
      cover: null,
      description: "Songs liked by you.",
    });
  }

  const current = await getSettings();
  if (current) {
    await db.update(settings).set({ musicFolder }).where(eq(settings.id, current.id));
  } else {
    await db.insert(settings).values({ musicFolder });
  }
};

export const getLastFmSettings = async () => {
  const s = await getSettings();
  return {
    lastFmUsername: s?.lastFmUsername ?? null,
    lastFmSessionKey: s?.lastFmSessionKey ?? null,
    enableLastFm: !!s?.enableLastFm,
    scrobbleThreshold: s?.scrobbleThreshold ?? 50,
    lastFmApiKey: s?.lastFmApiKey ?? null,
    hasLastFmApiSecret: !!s?.lastFmApiSecret,
  };
};

export const getLastFmCredentials = async () => {
  const s = await getSettings();
  return {
    apiKey: s?.lastFmApiKey || process.env.LASTFM_API_KEY || "",
    apiSecret: s?.lastFmApiSecret || process.env.LASTFM_API_SECRET || "",
    sessionKey: s?.lastFmSessionKey || null,
    username: s?.lastFmUsername || null,
  };
};

export const updateLastFmSettings = async (data: {
  lastFmUsername?: string | null;
  lastFmSessionKey?: string | null;
  enableLastFm?: boolean;
  scrobbleThreshold?: number;
  lastFmApiKey?: string | null;
  lastFmApiSecret?: string | null;
}) => {
  try {
    const patch: Partial<typeof settings.$inferInsert> = {};
    for (const key of [
      "lastFmUsername",
      "lastFmSessionKey",
      "enableLastFm",
      "lastFmApiKey",
      "lastFmApiSecret",
    ] as const) {
      if (data[key] !== undefined) (patch as any)[key] = data[key];
    }
    if (data.scrobbleThreshold !== undefined) {
      patch.scrobbleThreshold = Math.min(100, Math.max(50, data.scrobbleThreshold || 50));
    }

    const current = await getSettings();
    if (!current) {
      await db.insert(settings).values(patch);
    } else if (Object.keys(patch).length) {
      await db.update(settings).set(patch).where(eq(settings.id, current.id));
    }
    return true;
  } catch (error) {
    console.error("Error updating LastFM settings:", error);
    return false;
  }
};

/* ------------------------------------------------------------------------ */
/* Library                                                                   */
/* ------------------------------------------------------------------------ */

export const getLibraryStats = async () => {
  const row = sqlite
    .prepare(
      `SELECT (SELECT COUNT(*) FROM songs) AS songs,
              (SELECT COUNT(*) FROM albums) AS albums,
              (SELECT COUNT(*) FROM playlists) AS playlists`,
    )
    .get() as { songs: number; albums: number; playlists: number };
  return row;
};

export const getSongs = async (page: number = 1, limit: number = 30) => {
  return await db.query.songs.findMany({
    with: { album: true },
    limit,
    offset: (Math.max(1, page) - 1) * limit,
    orderBy: (s, { asc }) => [asc(sql`${s.name} COLLATE NOCASE`), asc(s.id)],
  });
};

export const getAllSongs = async () => {
  return await db.query.songs.findMany({
    with: { album: true },
    orderBy: (s, { asc }) => [asc(sql`${s.name} COLLATE NOCASE`), asc(s.id)],
  });
};

export const getAlbumsWithDuration = async (page: number = 1, limit: number = 15) => {
  return await db
    .select({
      id: albums.id,
      name: albums.name,
      artist: albums.artist,
      year: albums.year,
      cover: albums.cover,
      duration: albumDuration,
    })
    .from(albums)
    .orderBy(asc(sql`${albums.name} COLLATE NOCASE`), asc(albums.id))
    .limit(limit)
    .offset((Math.max(1, page) - 1) * limit);
};

// Kept for the existing "getAlbums" IPC channel.
export const getAlbums = getAlbumsWithDuration;

export const getAlbumWithSongs = async (id: number) => {
  const album = await db.query.albums.findFirst({
    where: eq(albums.id, Number(id)),
    with: {
      songs: {
        with: { album: true },
        orderBy: (s) => trackOrder(s),
      },
    },
  });
  if (!album) return null;

  return {
    ...album,
    duration: album.songs.reduce((total, s) => total + (s.duration || 0), 0),
  };
};

export const getRandomLibraryItems = async () => {
  const randomAlbums = await db
    .select({
      id: albums.id,
      name: albums.name,
      artist: albums.artist,
      year: albums.year,
      cover: albums.cover,
      duration: albumDuration,
    })
    .from(albums)
    .orderBy(sql`RANDOM()`)
    .limit(10);

  const randomSongs = await db.query.songs.findMany({
    with: { album: true },
    limit: 10,
    orderBy: sql`RANDOM()`,
  });

  return { albums: randomAlbums, songs: randomSongs };
};

/* ------------------------------------------------------------------------ */
/* Search                                                                    */
/* ------------------------------------------------------------------------ */

export const searchDB = async (query: string) => {
  if (!query?.trim()) {
    return { searchAlbums: [], searchPlaylists: [], searchSongs: [], searchArtists: [] };
  }
  const term = likeTerm(query);

  const searchAlbums = await db.query.albums.findMany({
    where: likeCI(albums.name, term),
    limit: 5,
  });

  const searchPlaylists = await db.query.playlists.findMany({
    where: likeCI(playlists.name, term),
    limit: 5,
  });

  const searchSongs = await db.query.songs.findMany({
    where: likeCI(songs.name, term),
    with: { album: true },
    limit: 5,
  });

  const artistRows = sqlite
    .prepare(
      `SELECT name FROM (
         SELECT artist AS name FROM albums WHERE artist LIKE ? ESCAPE '\\'
         UNION
         SELECT artist AS name FROM songs WHERE artist LIKE ? ESCAPE '\\'
       ) WHERE name IS NOT NULL ORDER BY name COLLATE NOCASE LIMIT 5`,
    )
    .all(term, term) as { name: string }[];

  return {
    searchAlbums,
    searchPlaylists,
    searchSongs,
    searchArtists: artistRows,
  };
};

export const searchSongs = async (query: string) => {
  if (!query?.trim()) return [];
  const term = likeTerm(query);

  return await db.query.songs.findMany({
    where: or(
      likeCI(songs.name, term),
      likeCI(songs.artist, term),
      exists(
        db
          .select({ one: sql`1` })
          .from(albums)
          .where(and(eq(albums.id, songs.albumId), likeCI(albums.name, term))),
      ),
    ),
    with: { album: true },
    limit: 100,
    orderBy: (s, { asc }) => [asc(sql`${s.name} COLLATE NOCASE`)],
  });
};

/* ------------------------------------------------------------------------ */
/* Artists                                                                   */
/* ------------------------------------------------------------------------ */

export const getArtistWithAlbums = async (artist: string) => {
  const empty = {
    name: artist || "Unknown Artist",
    albums: [],
    albumsWithSongs: [],
    songs: [],
    stats: null,
  };
  if (!artist) return empty;

  try {
    const artistAlbums = await db.query.albums.findMany({
      where: eq(albums.artist, artist),
      orderBy: (a, { asc }) => [asc(a.year), asc(a.name)],
      with: {
        songs: {
          with: { album: true },
          orderBy: (s) => trackOrder(s),
        },
      },
    });

    const artistSongs = await db.query.songs.findMany({
      where: eq(songs.artist, artist),
      with: { album: true },
      orderBy: (s, { asc }) => [asc(sql`${s.name} COLLATE NOCASE`)],
    });

    const totalDuration = artistSongs.reduce((sum, s) => sum + (s.duration || 0), 0);
    const genres = new Set<string>();
    const formats = new Set<string>();
    for (const s of artistSongs) {
      if (s.genre) genres.add(s.genre);
      const ext = s.filePath?.split(".").pop()?.toUpperCase();
      if (ext) formats.add(ext);
    }

    const years = artistAlbums.map((a) => a.year).filter((y): y is number => !!y);
    const yearRange = years.length
      ? { start: Math.min(...years), end: Math.max(...years) }
      : null;

    return {
      name: artist,
      albums: artistAlbums.map(({ songs: _songs, ...a }) => a),
      albumsWithSongs: artistAlbums,
      songs: artistSongs,
      stats: {
        totalSongs: artistSongs.length,
        totalAlbums: artistAlbums.length,
        totalDuration,
        genres: [...genres],
        formats: [...formats],
        yearRange,
        topSongs: artistSongs.slice(0, 5).map((s) => ({
          id: s.id,
          name: s.name,
          duration: s.duration,
          album: s.album?.name || "Unknown Album",
        })),
      },
    };
  } catch (error) {
    console.error(`Error in getArtistWithAlbums for "${artist}":`, error);
    return empty;
  }
};

export const getAllArtists = async () => {
  try {
    const rows = sqlite
      .prepare(
        `WITH names AS (
           SELECT artist AS name FROM albums WHERE artist IS NOT NULL
           UNION
           SELECT artist AS name FROM songs WHERE artist IS NOT NULL
         )
         SELECT n.name AS name,
                (SELECT COUNT(*) FROM albums a WHERE a.artist = n.name) AS albumCount,
                (SELECT COUNT(*) FROM songs s
                  WHERE s.artist = n.name
                     OR s.albumId IN (SELECT a.id FROM albums a WHERE a.artist = n.name)) AS songCount,
                COALESCE(
                  (SELECT MAX(a.cover) FROM albums a WHERE a.artist = n.name),
                  (SELECT MAX(a.cover) FROM songs s JOIN albums a ON a.id = s.albumId WHERE s.artist = n.name)
                ) AS cover
         FROM names n
         ORDER BY n.name COLLATE NOCASE`,
      )
      .all();
    return rows as { name: string; albumCount: number; songCount: number; cover: string | null }[];
  } catch (error) {
    console.error("Error getting all artists:", error);
    return [];
  }
};

/* ------------------------------------------------------------------------ */
/* Playlists                                                                 */
/* ------------------------------------------------------------------------ */

export const getPlaylists = async () => {
  return await db.select().from(playlists).orderBy(asc(playlists.id));
};

export const createPlaylist = async (data: {
  name: string;
  description?: string;
  cover?: string | null;
}) => {
  return await db.insert(playlists).values({
    name: data.name,
    description: data.description || "An epic playlist created by you.",
    cover: data.cover || null,
  });
};

export const deletePlaylist = async (data: { id: number }) => {
  if (Number(data.id) === FAVOURITES_PLAYLIST_ID) {
    throw new Error("The Favourites playlist can't be deleted");
  }

  const [existing] = await db.select().from(playlists).where(eq(playlists.id, data.id));
  if (!existing) throw new Error(`Playlist ${data.id} not found`);

  db.transaction((tx) => {
    tx.delete(playlistSongs).where(eq(playlistSongs.playlistId, data.id)).run();
    tx.delete(playlists).where(eq(playlists.id, data.id)).run();
  });

  if (existing.cover && path.resolve(existing.cover).startsWith(UPLOADS_DIR + path.sep)) {
    fs.promises.unlink(existing.cover).catch(() => undefined);
  }

  return { message: `Playlist ${data.id} deleted successfully` };
};

export const updatePlaylist = async (payload: {
  id: number;
  data: { name?: string; description?: string; cover?: string | null };
}) => {
  const { id, data } = payload;
  const patch: Partial<typeof playlists.$inferInsert> = {};
  if (data.name) patch.name = data.name;
  if (data.description !== undefined) {
    patch.description = data.description || "An epic playlist created by you.";
  }
  if (data.cover !== undefined) patch.cover = data.cover;

  if (!Object.keys(patch).length) return true;
  await db.update(playlists).set(patch).where(eq(playlists.id, id));
  return true;
};

export const getPlaylistWithSongs = async (id: number) => {
  const playlistId = Number(id);
  const playlist = await db.query.playlists.findFirst({
    where: eq(playlists.id, playlistId),
  });
  if (!playlist) return null;

  // Keep the order songs were added in (rowid of the link table).
  const links = sqlite
    .prepare(`SELECT songId FROM playlistSongs WHERE playlistId = ? ORDER BY rowid`)
    .all(playlistId) as { songId: number }[];
  const ids = links.map((l) => l.songId);

  const rows = ids.length
    ? await db.query.songs.findMany({
        where: inArray(songs.id, ids),
        with: { album: true },
      })
    : [];
  const byId = new Map(rows.map((r) => [r.id, r]));

  return {
    ...playlist,
    songs: ids.map((i) => byId.get(i)).filter(Boolean),
  };
};

export const addSongToPlaylist = async (playlistId: number, songId: number) => {
  const result = sqlite
    .prepare(`INSERT OR IGNORE INTO playlistSongs (playlistId, songId) VALUES (?, ?)`)
    .run(playlistId, songId);
  return result.changes > 0;
};

export const removeSongFromPlaylist = async (playlistId: number, songId: number) => {
  await db
    .delete(playlistSongs)
    .where(and(eq(playlistSongs.playlistId, playlistId), eq(playlistSongs.songId, songId)));
  return true;
};

/* ------------------------------------------------------------------------ */
/* Favourites                                                                */
/* ------------------------------------------------------------------------ */

export const isSongFavorite = async (file: string) => {
  const row = sqlite
    .prepare(
      `SELECT 1 FROM playlistSongs ps JOIN songs s ON s.id = ps.songId
       WHERE ps.playlistId = ? AND s.filePath = ? LIMIT 1`,
    )
    .get(FAVOURITES_PLAYLIST_ID, file);
  return !!row;
};

/** Toggle a song in Favourites. Returns the new favourite state. */
export const addToFavourites = async (songId: number) => {
  const added = await addSongToPlaylist(FAVOURITES_PLAYLIST_ID, songId);
  if (!added) {
    await removeSongFromPlaylist(FAVOURITES_PLAYLIST_ID, songId);
  }
  return added;
};

export const getSongsByIds = async (ids: number[]) => {
  const clean = (Array.isArray(ids) ? ids : []).map(Number).filter(Number.isFinite);
  if (!clean.length) return [];
  const rows = [];
  for (let i = 0; i < clean.length; i += 900) {
    rows.push(
      ...(await db.query.songs.findMany({
        where: inArray(songs.id, clean.slice(i, i + 900)),
        with: { album: true },
      })),
    );
  }
  return rows;
};

/** Library albums whose tracks live in any of the given folders. */
export const getAlbumsByFolders = (folders: string[]) => {
  const unique = [...new Set(folders.filter(Boolean))];
  if (!unique.length) return [] as { id: number; cover: string | null; dir: string }[];
  const placeholders = unique.map(() => "?").join(",");
  return sqlite
    .prepare(
      `SELECT a.id AS id, a.cover AS cover, rtrim(s.filePath, replace(s.filePath, '/', '')) AS dir
       FROM songs s JOIN albums a ON a.id = s.albumId
       WHERE rtrim(rtrim(s.filePath, replace(s.filePath, '/', '')), '/') IN (${placeholders})
       GROUP BY a.id, dir`,
    )
    .all(...unique) as { id: number; cover: string | null; dir: string }[];
};

export const getSongByPath = async (filePath: string) => {
  return await db.query.songs.findFirst({
    where: eq(songs.filePath, filePath),
    with: { album: true },
  });
};

/** Albums with no cover art that we know the folder of. */
export const getAlbumsWithoutCover = () =>
  db
    .select({ id: albums.id, name: albums.name, artist: albums.artist, folder: albums.folder })
    .from(albums)
    .where(and(isNull(albums.cover), isNotNull(albums.folder)))
    .all();
