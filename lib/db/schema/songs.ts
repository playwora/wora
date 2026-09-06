import { relations } from "drizzle-orm";
import { integer, sqliteTable as table, text } from "drizzle-orm/sqlite-core";

import { albums } from "./albums";

export const songs = table("songs", {
  id: integer("id", { mode: "number" }).primaryKey({ autoIncrement: true }),
  path: text("path"),
  name: text("name"),
  artist: text("artist"),
  duration: integer("duration"),
  track: integer("track"),
  disc: integer("disc"),
  album: integer("album").references(() => albums.id),
});

export const songsRelations = relations(songs, ({ one }) => ({
  album: one(albums, {
    fields: [songs.album],
    references: [albums.id],
  }),
}));
