import { z } from "zod";
import { procedure, router } from "./trpc";
import { parseFile } from "music-metadata";

export const appRouter = router({
  metadata: procedure.input(z.string()).query(async ({ input }) => {
    try {
      const filePath = input;
      const metadata = await parseFile(filePath);
      return {
        message: metadata,
      };
    } catch (error) {
      return {
        message: `Error parsing metadata: ${error}`,
      };
    }
  }),
  create: procedure.input(z.string()).mutation(async ({ input }) => {
    try {
      const dbPath = input;
      return {
        message: `Wora → Database path: ${dbPath}`,
      };
    } catch (error) {
      return {
        message: `Error creating database: ${error}`,
      };
    }
  }),
});

export type AppRouter = typeof appRouter;
