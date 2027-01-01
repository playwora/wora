import {
  integer,
  sqliteTable as table,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

export const albums = table(
  "albums",
  {
    id: integer("id", { mode: "number" }).primaryKey({ autoIncrement: true }),
    name: text("name"),
    artist: text("artist"),
    year: integer("year"),
    cover: text("cover"),
  },
  (t) => ({
    nameArtistUnique: uniqueIndex("albums_name_artist_unique").on(
      t.name,
      t.artist,
    ),
  }),
);
