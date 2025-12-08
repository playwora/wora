import { integer, sqliteTable as table, text } from "drizzle-orm/sqlite-core";

export const playlists = table("playlists", {
  id: integer("id", { mode: "number" }).primaryKey({ autoIncrement: true }),
  name: text("name").notNull().unique(),
  description: text("description").notNull(),
  cover: text("cover").notNull(),
});
