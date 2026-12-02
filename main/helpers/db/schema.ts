import { integer, real, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { relations } from "drizzle-orm";

// NOTE: the physical schema is created and migrated in createDB.ts.
// Keep these definitions in sync with those migrations.

export const settings = sqliteTable("settings", {
  id: integer("id", { mode: "number" }).primaryKey({ autoIncrement: true }),
  name: text("name"),
  profilePicture: text("profilePicture"),
  musicFolder: text("musicFolder"),
  lastFmUsername: text("lastFmUsername"),
  lastFmSessionKey: text("lastFmSessionKey"),
  lastFmApiKey: text("lastFmApiKey"),
  lastFmApiSecret: text("lastFmApiSecret"),
  enableLastFm: integer("enableLastFm", { mode: "boolean" }).default(false),
  scrobbleThreshold: integer("scrobbleThreshold").default(50),
  enableDiscordRpc: integer("enableDiscordRpc", { mode: "boolean" }).default(
    true,
  ),
});

export const albums = sqliteTable("albums", {
  id: integer("id", { mode: "number" }).primaryKey({ autoIncrement: true }),
  name: text("name"),
  artist: text("artist"),
  year: integer("year"),
  cover: text("cover"),
  // Directory of the first track seen for this album. Used to group
  // compilations that have no ALBUMARTIST tag.
  folder: text("folder"),
});

export const songs = sqliteTable("songs", {
  id: integer("id", { mode: "number" }).primaryKey({ autoIncrement: true }),
  filePath: text("filePath"),
  name: text("name"),
  artist: text("artist"),
  duration: integer("duration"),
  albumId: integer("albumId").references(() => albums.id),
  trackNumber: integer("trackNumber"),
  discNumber: integer("discNumber"),
  genre: text("genre"),
  codec: text("codec"),
  sampleRate: integer("sampleRate"),
  bitDepth: integer("bitDepth"),
  bitrate: integer("bitrate"),
  lossless: integer("lossless", { mode: "boolean" }),
  replayGainTrack: real("replayGainTrack"),
  replayGainTrackPeak: real("replayGainTrackPeak"),
  replayGainAlbum: real("replayGainAlbum"),
  replayGainAlbumPeak: real("replayGainAlbumPeak"),
  fileSize: integer("fileSize"),
  mtime: real("mtime"),
});

export const albumsRelations = relations(albums, ({ many }) => ({
  songs: many(songs),
}));

export const songsRelations = relations(songs, ({ one }) => ({
  album: one(albums, {
    fields: [songs.albumId],
    references: [albums.id],
  }),
}));

export const playlists = sqliteTable("playlists", {
  id: integer("id", { mode: "number" }).primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  description: text("description"),
  cover: text("cover"),
});

export const playlistSongs = sqliteTable("playlistSongs", {
  playlistId: integer("playlistId").references(() => playlists.id, {
    onDelete: "cascade",
  }),
  songId: integer("songId").references(() => songs.id, {
    onDelete: "cascade",
  }),
});

export const playlistRelations = relations(playlists, ({ many }) => ({
  songs: many(playlistSongs),
}));

export const playlistSongRelations = relations(playlistSongs, ({ one }) => ({
  playlist: one(playlists, {
    fields: [playlistSongs.playlistId],
    references: [playlists.id],
  }),
  song: one(songs, { fields: [playlistSongs.songId], references: [songs.id] }),
}));
