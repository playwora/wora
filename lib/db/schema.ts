import { integer, sqliteTable as table, text } from "drizzle-orm/sqlite-core";
import { relations } from "drizzle-orm";

export const settings = table("settings", {
  id: integer("id", { mode: "number" }).primaryKey({ autoIncrement: true }),
  username: text("username"),
  picture: text("picture"),
  folders: text("folders", { mode: "json" }).$type<string[]>(),
});

export const albums = table("albums", {
  id: integer("id", { mode: "number" }).primaryKey({ autoIncrement: true }),
  name: text("name"),
  artist: text("artist"),
  year: integer("year"),
  cover: text("cover"),
});

export const songs = table("songs", {
  id: integer("id", { mode: "number" }).primaryKey({ autoIncrement: true }),
  path: text("path"),
  name: text("name"),
  artist: text("artist"),
  duration: integer("duration"),
  lossless: integer("lossless", { mode: "boolean" }).notNull().default(false),
  album: integer("album").references(() => albums.id),
});

export const albumsRelations = relations(albums, ({ many }) => ({
  songs: many(songs),
}));

export const songsRelations = relations(songs, ({ one }) => ({
  album: one(albums, {
    fields: [songs.album],
    references: [albums.id],
  }),
}));

export const playlists = table("playlists", {
  id: integer("id", { mode: "number" }).primaryKey({ autoIncrement: true }),
  name: text("name").notNull().unique(),
  description: text("description").notNull(),
  cover: text("cover").notNull(),
});

export const playlistSongs = table("playlistSongs", {
  playlist: integer("playlist").references(() => playlists.id, {
    onDelete: "cascade",
  }),
  song: integer("song").references(() => songs.id, {
    onDelete: "cascade",
  }),
});

export const playlistRelations = relations(playlists, ({ many }) => ({
  songs: many(playlistSongs),
}));

export const playlistSongRelations = relations(playlistSongs, ({ one }) => ({
  playlist: one(playlists, {
    fields: [playlistSongs.playlist],
    references: [playlists.id],
  }),
  song: one(songs, { fields: [playlistSongs.song], references: [songs.id] }),
}));
