import { eq, sql } from "drizzle-orm";
import { integer, sqliteTable as table, text } from "drizzle-orm/sqlite-core";
import { log } from "@/lib/logger";
import { migrations } from "./migrations.gen";
import { db } from "./proxy";

export const dm = table("__drizzle_migrations", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  hash: text("hash").notNull().unique(),
  createdAt: integer("created_at").notNull(),
});

export async function migrate() {
  await db.run(sql`
      CREATE TABLE IF NOT EXISTS "__drizzle_migrations" (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        hash text NOT NULL UNIQUE,
        created_at numeric
      )
    `);

  for (const migration of migrations) {
    const existing = await db
      .select()
      .from(dm)
      .where(eq(dm.hash, migration.name));

    if (existing.length === 0) {
      await db.run(sql.raw(migration.sql));
      await db
        .insert(dm)
        .values({ hash: migration.name, createdAt: Date.now() });
    }
  }

  log("Migrations completed", "info");
}
