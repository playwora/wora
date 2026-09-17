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

// @hiaaryan: The drizzle database instance.
export const db = drizzle<typeof schema>(
  async (sql, params, method) => {
    const sqlite = await getDb();
    // oxlint-disable-next-line typescript/no-explicit-any -- Rows are expected to be any
    let rows: any = [];
    let results = [];

    if (isSelectQuery(sql) || hasReturning(sql)) {
      // @hiaaryan: Rethrown, not swallowed: an empty array here reads as an empty library.
      rows = await sqlite.select(sql, params).catch((e) => {
        log(`SQL Error: ${e}`, "error");
        throw e;
      });
    } else {
      rows = await sqlite.execute(sql, params).catch((e) => {
        log(`SQL Error: ${e}`, "error");
        throw e;
      });
      return { rows: [] };
    }

    // oxlint-disable-next-line typescript/no-explicit-any -- Rows are expected to be any
    rows = rows.map((row: any) => {
      return Object.values(row);
    });

    results = method === "all" ? rows : rows[0];
    return { rows: results };
  },
  { schema: schema },
);

// @hiaaryan: True when the query is a SELECT.
function isSelectQuery(sql: string): boolean {
  const selectRegex = /^\s*SELECT\b/i;
  return selectRegex.test(sql);
}

// @hiaaryan: True when the query has a RETURNING clause.
function hasReturning(sql: string): boolean {
  return /\bRETURNING\b/i.test(sql);
}
