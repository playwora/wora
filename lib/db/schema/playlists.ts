import {
  integer,
  primaryKey,
  sqliteTable as table,
  text,
} from "drizzle-orm/sqlite-core";

import { songs } from "./songs";

export const playlists = table("playlists", {
  id: integer("id", { mode: "number" }).primaryKey({ autoIncrement: true }),
  name: text("name").notNull().unique(),
});

// @hiaaryan: A song's place in a playlist, kept in the order added. It goes when either does.
export const playlistSongs = table(
  "playlist_songs",
  {
    playlist: integer("playlist")
      .notNull()
      .references(() => playlists.id, { onDelete: "cascade" }),
    song: integer("song")
      .notNull()
      .references(() => songs.id, { onDelete: "cascade" }),
    added: integer("added").notNull(),
  },
  (t) => ({ pk: primaryKey({ columns: [t.playlist, t.song] }) }),
);
