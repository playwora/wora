import { drizzle } from "drizzle-orm/sqlite-proxy";
import Database, { QueryResult } from "@tauri-apps/plugin-sql";
import * as schema from "./schema";
import { log } from "@/components/app/logger";

/**
 * Represents the result of a SELECT query.
 */
export type SelectQueryResult = {
  [key: string]: QueryResult;
};

/**
 * Loads the sqlite database via the Tauri Proxy.
 */
export async function getDb() {
  return await Database.load("sqlite:wora.db");
}

/**
 * The drizzle database instance.
 */
export const db = drizzle<typeof schema>(
  async (sql, params, method) => {
    const sqlite = await getDb();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let rows: any = [];
    let results = [];

    if (isSelectQuery(sql)) {
      rows = await sqlite.select(sql, params).catch((e) => {
        log(`SQL Error: ${e}`, "error");
        return [];
      });
    } else {
      rows = await sqlite.execute(sql, params).catch((e) => {
        log(`SQL Error: ${e}`, "error");
        return [];
      });
      return { rows: [] };
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    rows = rows.map((row: any) => {
      return Object.values(row);
    });

    results = method === "all" ? rows : rows[0];
    await sqlite.close();
    return { rows: results };
  },
  { schema: schema }
);

/**
 * Checks if the given SQL query is a SELECT query.
 * @param sql The SQL query to check.
 * @returns True if the query is a SELECT query, false otherwise.
 */
function isSelectQuery(sql: string): boolean {
  const selectRegex = /^\s*SELECT\b/i;
  return selectRegex.test(sql);
}
