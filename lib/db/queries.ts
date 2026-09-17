import { asc, eq, inArray, sql } from "drizzle-orm";

import { db } from "./proxy";
import { albums, settings, songs } from "./schema";

export const getAlbums = async () => {
  return await db.select().from(albums).orderBy(asc(albums.name));
};

// @hiaaryan: A row as `getAlbums` returns it — inferred from the query, not the table.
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
    .select({
      path: songs.path,
      name: songs.name,
      artist: songs.artist,
      duration: songs.duration,
      cover: albums.cover,
    })
    .from(songs)
    .leftJoin(albums, eq(songs.album, albums.id))
    .where(inArray(songs.path, paths));
};

// @hiaaryan: A row as `getSongsByPaths` returns it — the album cover comes along.
export type QueueSong = Awaited<ReturnType<typeof getSongsByPaths>>[number];

// @hiaaryan: Every track alphabetically; without `collate nocase` SQLite sorts capitals first.
export const getAllSongs = async () => {
  return await db
    .select({
      id: songs.id,
      path: songs.path,
      name: songs.name,
      artist: songs.artist,
      duration: songs.duration,
      cover: albums.cover,
    })
    .from(songs)
    .leftJoin(albums, eq(songs.album, albums.id))
    .orderBy(sql`${songs.name} collate nocase`);
};

// @hiaaryan: A row as `getAllSongs` returns it.
export type LibrarySong = Awaited<ReturnType<typeof getAllSongs>>[number];

// @hiaaryan: The folder chosen at setup; startup routes on whether it is still there.
export const getLibraryFolder = async () => {
  const row = await db
    .select({ folders: settings.folders })
    .from(settings)
    .limit(1)
    .get();

  return row?.folders?.[0] ?? null;
};

// @hiaaryan: Updates in place rather than replacing the row, so other settings survive.
export const setLibraryFolder = async (folder: string) => {
  const existing = await db
    .select({ id: settings.id })
    .from(settings)
    .limit(1)
    .get();

  if (existing) {
    await db
      .update(settings)
      .set({ folders: [folder] })
      .where(eq(settings.id, existing.id));
    return;
  }

  await db.insert(settings).values({ folders: [folder] });
};
