import Database from "@tauri-apps/plugin-sql";
import { drizzle } from "drizzle-orm/sqlite-proxy";

import * as schema from "@/lib/db/schema";
import { log } from "@/lib/logger";

// @hiaaryan: Cached: `Database.load` opens a new pool every call, and this runs per query.
let connection: Promise<Database> | null = null;

function getDb(): Promise<Database> {
  connection ??= Database.load("sqlite:wora.db");
  return connection;
}

export const db = drizzle<typeof schema>(
  async (sql, params, method) => {
    const sqlite = await getDb();
    // @hiaaryan: Rethrown, not swallowed: an empty array here reads as an empty library.
    const fail = (e: unknown): never => {
      log(`SQL Error: ${e}`, "error");
      throw e;
    };

    if (!isSelectQuery(sql) && !hasReturning(sql)) {
      await sqlite.execute(sql, params).catch(fail);
      return { rows: [] };
    }

    const rows = (
      await sqlite.select<Record<string, unknown>[]>(sql, params).catch(fail)
    ).map((row) => Object.values(row));
    return { rows: method === "all" ? rows : rows[0] };
  },
  { schema: schema },
);

function isSelectQuery(sql: string): boolean {
  const selectRegex = /^\s*SELECT\b/i;
  return selectRegex.test(sql);
}

function hasReturning(sql: string): boolean {
  return /\bRETURNING\b/i.test(sql);
}
