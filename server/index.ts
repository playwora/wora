import fastify from "fastify";
import cors from "@fastify/cors";
import { fastifyTRPCPlugin } from "@trpc/server/adapters/fastify";
import { createContext } from "./context";
import { appRouter } from "./router";
import Database from "better-sqlite3";

async function startServer() {
  const server = fastify({ maxParamLength: 5000 });

  server.get("/healthz", async () => "ok");

  server.register(cors, {
    origin: (origin, cb) => {
      const allowed = ["http://localhost:3000"];
      if (!origin || allowed.includes(origin)) cb(null, true);
      else cb(null, false);
    },
  });

  server.register(fastifyTRPCPlugin, {
    prefix: "/trpc",
    trpcOptions: { router: appRouter, createContext },
  });

  const info = await server.listen({
    host: "127.0.0.1",
    port: 4555,
  });
  console.log("[sidecar] listening:", info);
}

function startDb() {
  const db = new Database(".db/wora.db");
  db.pragma("journal_mode = WAL");
}

async function main() {
  const command = process.argv[2];

  switch (command) {
    case "initialize": {
      await startServer();
      break;
    }
    default: {
      console.error(`unknown command ${command}`);
      process.exit(1);
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
