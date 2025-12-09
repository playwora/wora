import Database, { type QueryResult } from "@tauri-apps/plugin-sql";
import { drizzle } from "drizzle-orm/sqlite-proxy";
import * as schema from "@/lib/db/schema";
import { log } from "@/lib/logger";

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
    // biome-ignore lint/suspicious/noExplicitAny: Rows are expected to be any
    let rows: any = [];
    let results = [];

    if (isSelectQuery(sql) || hasReturning(sql)) {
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

    // biome-ignore lint/suspicious/noExplicitAny: Rows are expected to be any
    rows = rows.map((row: any) => {
      return Object.values(row);
    });

    results = method === "all" ? rows : rows[0];
    return { rows: results };
  },
  { schema: schema },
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

/**
 * Checks if the given SQL query has RETURNING clause.
 * @param sql The SQL query to check.
 * @returns True if the query has RETURNING clause, false otherwise.
 */
function hasReturning(sql: string): boolean {
  return /\bRETURNING\b/i.test(sql);
}
