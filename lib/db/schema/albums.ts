import { relations } from "drizzle-orm";
import { integer, sqliteTable as table, text } from "drizzle-orm/sqlite-core";
import { songs } from "./songs";

export const albums = table("albums", {
  id: integer("id", { mode: "number" }).primaryKey({ autoIncrement: true }),
  name: text("name"),
  artist: text("artist"),
  year: integer("year"),
  cover: text("cover"),
});

export const albumRelations = relations(albums, ({ many }) => ({
  songs: many(songs),
}));
