import { defineConfig } from "drizzle-kit";

export default defineConfig({
  schema: "./lib/db/schema",
  dialect: "sqlite",
  dbCredentials: {
    url: "sqlite:library.db",
  },
  out: "./lib/db/migrations",
});
