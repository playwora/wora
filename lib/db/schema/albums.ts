import { relations } from "drizzle-orm";
import {
  integer,
  sqliteTable as table,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import { songs } from "./songs";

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
    nameArtistYearUnique: uniqueIndex("albums_name_artist_year_unique").on(
      t.name,
      t.artist,
      t.year
    ),
  })
);

export const albumRelations = relations(albums, ({ many }) => ({
  songs: many(songs),
}));
