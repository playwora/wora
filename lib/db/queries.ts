import { asc, eq, inArray, sql } from "drizzle-orm";

import { db } from "./proxy";
import { albums, songs } from "./schema";

export const getAlbums = async () => {
  return await db.select().from(albums).orderBy(asc(albums.name));
};

/** A row as `getAlbums` returns it — inferred from the query, not the table. */
export type Album = Awaited<ReturnType<typeof getAlbums>>[number];

export const getAlbum = async (id: number) => {
  return await db.select().from(albums).where(eq(albums.id, id)).get();
};

/** Songs on one album in sequence. Untagged tracks sort last rather than first. */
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

/** A row as `getAlbumSongs` actually returns it. */
export type Song = Awaited<ReturnType<typeof getAlbumSongs>>[number];

/**
 * Resolves an arbitrary set of paths, for turning a queue into library rows.
 * Joined to albums so a row carries its cover without a second lookup.
 */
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

/** A row as `getSongsByPaths` returns it — the album cover comes along. */
export type QueueSong = Awaited<ReturnType<typeof getSongsByPaths>>[number];
