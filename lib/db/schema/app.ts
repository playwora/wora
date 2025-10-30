import { integer, sqliteTable as table, text } from "drizzle-orm/sqlite-core";

export const settings = table("settings", {
  id: integer("id", { mode: "number" }).primaryKey({ autoIncrement: true }),
  username: text("username"),
  picture: text("picture"),
  folders: text("folders", { mode: "json" }).$type<string[]>(),
});
