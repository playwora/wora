import { getDb } from "./proxy";
import { migrations } from "./migrations.gen";
import { log } from "@/components/app/logger";

export async function migrate() {
  const sqlite = await getDb();

  const migrationTableCreate = /*sql*/ `
    CREATE TABLE IF NOT EXISTS "__drizzle_migrations" (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      hash text NOT NULL UNIQUE,
      created_at numeric
    )
  `;

  await sqlite.execute(migrationTableCreate, []);

  for (const migration of migrations) {
    const dbMigrations = (await sqlite.select(
      /*sql*/ `SELECT id, hash, created_at FROM "__drizzle_migrations" ORDER BY created_at DESC`,
    )) as unknown as { id: number; hash: string; created_at: number }[];

    const hasBeenRun = dbMigrations.find((m) => m?.hash === migration.name);

    if (!hasBeenRun) {
      await sqlite.execute(migration.sql, []);
      await sqlite.execute(
        /*sql*/ `INSERT INTO "__drizzle_migrations" (hash, created_at) VALUES ($1, $2)`,
        [migration.name, Date.now()],
      );
    }
  }

  log("Migrations complete", "info");
  await sqlite.close();
}
