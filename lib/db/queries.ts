import { asc, eq } from "drizzle-orm";

import { db } from "./proxy";
import { albums, songs } from "./schema";

export const getAlbums = async () => {
  return await db.select().from(albums).orderBy(asc(albums.name));
};

/**
 * A row as `getAlbums` actually returns it.
 *
 * Inferred from the query rather than the table so that narrowing the select
 * later updates every consumer, instead of leaving a hand-written shape to
 * quietly drift out of date.
 */
export type Album = Awaited<ReturnType<typeof getAlbums>>[number];

export const getAlbum = async (id: number) => {
  return await db.select().from(albums).where(eq(albums.id, id)).get();
};

/**
 * Songs on one album.
 *
 * Ordered by name because the schema has no track number — see the note in
 * `scan.ts`; the tags carry one, it just isn't stored yet.
 */
export const getAlbumSongs = async (id: number) => {
  return await db
    .select()
    .from(songs)
    .where(eq(songs.album, id))
    .orderBy(asc(songs.name));
};

/** A row as `getAlbumSongs` actually returns it. */
export type Song = Awaited<ReturnType<typeof getAlbumSongs>>[number];
