import { z } from "zod";
import { procedure, router } from "./trpc";
import { parseFile } from "music-metadata";
import { inspect } from "node:util";

export const appRouter = router({
  metadata: procedure.input(z.string()).query(async ({ input }) => {
    try {
      const filePath = input;
      const metadata = await parseFile(filePath);
      console.log(inspect(metadata, { showHidden: false, depth: null }));
      return {
        message: metadata,
      };
    } catch (error) {
      console.error("Error parsing metadata:", error);
      return {
        message: "Error parsing metadata",
      };
    }
  }),
});

export type AppRouter = typeof appRouter;
