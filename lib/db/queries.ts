import { emit } from "@tauri-apps/api/event";
import { and, asc, count, eq, inArray, sql } from "drizzle-orm";

import { db } from "./proxy";
import { albums, playlists, playlistSongs, settings, songs } from "./schema";

// @hiaaryan: A track as every list shows it. The cover lives on the album, so each query
// that selects this joins to it.
const TRACK = {
  id: songs.id,
  path: songs.path,
  name: songs.name,
  artist: songs.artist,
  duration: songs.duration,
  cover: albums.cover,
};

export const getAlbums = async () => {
  return await db.select().from(albums).orderBy(asc(albums.name));
};

// @hiaaryan: A row as `getAlbums` returns it, inferred from the query, not the table.
export type Album = Awaited<ReturnType<typeof getAlbums>>[number];

export const getAlbum = async (id: number) => {
  return await db.select().from(albums).where(eq(albums.id, id)).get();
};

// @hiaaryan: Songs on one album in sequence. Untagged tracks sort last rather than first.
export const getAlbumSongs = async (id: number) => {
  return await db
    .select()
    .from(songs)
    .where(eq(songs.album, id))
    .orderBy(
      sql`coalesce(nullif(${songs.disc}, 0), 1)`,
      sql`coalesce(nullif(${songs.track}, 0), 9999)`,
      asc(songs.name),
    );
};

// @hiaaryan: A row as `getAlbumSongs` actually returns it.
export type Song = Awaited<ReturnType<typeof getAlbumSongs>>[number];

// @hiaaryan: Resolves paths to library rows, joined to albums so each carries its cover.
export const getSongsByPaths = async (paths: string[]) => {
  if (paths.length === 0) return [];
  return await db
    .select(TRACK)
    .from(songs)
    .leftJoin(albums, eq(songs.album, albums.id))
    .where(inArray(songs.path, paths));
};

// @hiaaryan: A row as `getSongsByPaths` returns it: the album cover comes along.
export type QueueSong = Awaited<ReturnType<typeof getSongsByPaths>>[number];

// @hiaaryan: Every track alphabetically; without `collate nocase` SQLite sorts capitals first.
export const getAllSongs = async () => {
  return await db
    .select(TRACK)
    .from(songs)
    .leftJoin(albums, eq(songs.album, albums.id))
    .orderBy(sql`${songs.name} collate nocase`);
};

// @hiaaryan: A row as `getAllSongs` returns it.
export type LibrarySong = Awaited<ReturnType<typeof getAllSongs>>[number];

// @hiaaryan: The album covers a playlist's songs come with, each once, as one JSON list.
const COVERS = sql`
  json_group_array(distinct ${albums.cover}) filter (where ${albums.cover} is not null)
`;

// @hiaaryan: Every playlist, how many songs it holds and the covers its art is made of.
// Oldest first: Favourites leads.
export const getPlaylists = async () => {
  return await db
    .select({
      id: playlists.id,
      name: playlists.name,
      songs: count(playlistSongs.song),
      covers: COVERS.mapWith((json: string) => JSON.parse(json) as string[]),
    })
    .from(playlists)
    .leftJoin(playlistSongs, eq(playlistSongs.playlist, playlists.id))
    .leftJoin(songs, eq(playlistSongs.song, songs.id))
    .leftJoin(albums, eq(songs.album, albums.id))
    .groupBy(playlists.id)
    .orderBy(playlists.id);
};

export type Playlist = Awaited<ReturnType<typeof getPlaylists>>[number];

export const getPlaylistSongs = async (id: number) => {
  return await db
    .select(TRACK)
    .from(playlistSongs)
    .innerJoin(songs, eq(playlistSongs.song, songs.id))
    .leftJoin(albums, eq(songs.album, albums.id))
    .where(eq(playlistSongs.playlist, id))
    .orderBy(playlistSongs.added);
};

// @hiaaryan: The four below end by telling every list on screen to read again.
const changed = () => emit("library-change");

// @hiaaryan: A name already taken, or a song already in, changes nothing.
export const createPlaylist = async (name: string) => {
  await db.insert(playlists).values({ name }).onConflictDoNothing();
  await changed();
};

export const deletePlaylist = async (id: number) => {
  await db.delete(playlists).where(eq(playlists.id, id));
  await changed();
};

export const addToPlaylist = async (playlist: number, song: number) => {
  await db
    .insert(playlistSongs)
    .values({ playlist, song, added: Date.now() })
    .onConflictDoNothing();
  await changed();
};

export const removeFromPlaylist = async (playlist: number, song: number) => {
  await db
    .delete(playlistSongs)
    .where(
      and(eq(playlistSongs.playlist, playlist), eq(playlistSongs.song, song)),
    );
  await changed();
};

// @hiaaryan: An album or a song whose name or artist fits the pattern, `!` escaping it.
const named = (table: typeof albums | typeof songs, pattern: string) =>
  sql`${table.name} like ${pattern} escape '!' or ${table.artist} like ${pattern} escape '!'`;

// @hiaaryan: Matched in SQLite, not in the page. A 10k-track library must not be pulled into
// memory to answer one query, and `limit` keeps the palette to what it can show anyway.
export const search = async (query: string, limit: number) => {
  // @hiaaryan: `%` and `_` are LIKE wildcards, so a user typing one must not widen the search.
  const pattern = `%${query.replace(/[!%_]/g, (char) => `!${char}`)}%`;

  const [matchedAlbums, matchedSongs] = await Promise.all([
    db
      .select()
      .from(albums)
      .where(named(albums, pattern))
      .orderBy(sql`${albums.name} collate nocase`)
      .limit(limit),
    db
      .select(TRACK)
      .from(songs)
      .leftJoin(albums, eq(songs.album, albums.id))
      .where(named(songs, pattern))
      .orderBy(sql`${songs.name} collate nocase`)
      .limit(limit),
  ]);

  return { albums: matchedAlbums, songs: matchedSongs };
};

// @hiaaryan: What one search yields, inferred from the query rather than restated.
export type LibraryMatches = Awaited<ReturnType<typeof search>>;

// @hiaaryan: The folders music is read from; startup routes on whether any is still there.
export const getLibraryFolders = async () => {
  const row = await db
    .select({ folders: settings.folders })
    .from(settings)
    .limit(1)
    .get();

  return row?.folders ?? [];
};

// @hiaaryan: How many songs sit under `folder`. By prefix up to a slash of either lean, so no
// name needs escaping and `Music` does not count `Music 2`.
export const countSongsUnder = async (folder: string) => {
  const base = folder.replace(/[\\/]+$/, "");
  const row = await db
    .select({ songs: count() })
    .from(songs)
    .where(
      inArray(sql`substr(${songs.path}, 1, ${base.length + 1})`, [
        `${base}/`,
        `${base}\\`,
      ]),
    )
    .get();

  return row?.songs ?? 0;
};

// @hiaaryan: Updates in place rather than replacing the row, so other settings survive.
export const setLibraryFolders = async (folders: string[]) => {
  const existing = await db
    .select({ id: settings.id })
    .from(settings)
    .limit(1)
    .get();

  if (existing) {
    await db
      .update(settings)
      .set({ folders })
      .where(eq(settings.id, existing.id));
    return;
  }

  await db.insert(settings).values({ folders });
};
