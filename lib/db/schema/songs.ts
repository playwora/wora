import { relations } from "drizzle-orm";
import {
  integer,
  sqliteTable as table,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

import { albums } from "./albums";

export const songs = table(
  "songs",
  {
    id: integer("id", { mode: "number" }).primaryKey({ autoIncrement: true }),
    path: text("path"),
    // @hiaaryan: When the file last changed, in ms. A scan reads a file again only when this
    // differs.
    stamp: integer("stamp"),
    name: text("name"),
    artist: text("artist"),
    duration: integer("duration"),
    track: integer("track"),
    disc: integer("disc"),
    album: integer("album").references(() => albums.id),
  },
  // @hiaaryan: One row per file, which is what lets a scan write a track over its old self.
  (t) => ({ pathUnique: uniqueIndex("songs_path_unique").on(t.path) }),
);

export const songsRelations = relations(songs, ({ one }) => ({
  album: one(albums, {
    fields: [songs.album],
    references: [albums.id],
  }),
}));
