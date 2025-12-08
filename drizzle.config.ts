import { defineConfig } from "drizzle-kit";

export default defineConfig({
  schema: "./lib/db/schema",
  dialect: "sqlite",
  dbCredentials: {
    url: "sqlite:wora.db",
  },
  out: "./lib/db/migrations",
});
