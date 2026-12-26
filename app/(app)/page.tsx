"use client";

import { emit } from "@tauri-apps/api/event";
import { readDir } from "@tauri-apps/plugin-fs";
import { useRouter } from "next/navigation";
import { useEffect } from "react";

import { commands } from "@/bindings";
import { migrate } from "@/lib/db/migrate";
import { db } from "@/lib/db/proxy";
import { getLibraryFolder } from "@/lib/db/queries";
import { log } from "@/lib/logger";
import { wholePercent } from "@/lib/progress";
import { follow } from "@/lib/scan";

// @hiaaryan: `exists` is not in `fs:default`; `readDir` is, and failing means it is gone.
async function reachable(folder: string) {
  try {
    await readDir(folder);
    return true;
  } catch {
    return false;
  }
}

// @hiaaryan: Module scope, so React's dev double-invoke cannot start two rescans.
let booted = false;

export default function Home() {
  const router = useRouter();

  useEffect(() => {
    if (booted) return;
    booted = true;

    // @hiaaryan: Deliberately uncancellable: booting once is the app's job, not this mount's.
    (async () => {
      let destination = "/setup";

      try {
        await db.run("SELECT 1");
        await migrate();

        const folder = await getLibraryFolder();
        if (folder !== null && (await reachable(folder))) {
          // @hiaaryan: Decided before the scan, or one bad file sends an existing library back to
          // first-run setup.
          destination = "/albums";

          // @hiaaryan: Caught up with what changed while shut, then watched until the app quits.
          await follow(
            folder,
            wholePercent((whole) => void emit("scan-progress", whole)),
          );
        }
      } catch (error) {
        log(`Startup failed: ${error}`, "error");
      }

      try {
        // @hiaaryan: `replace` so the gate never becomes a back-button destination.
        router.replace(destination);
      } finally {
        // @hiaaryan: Always reveal, or a failed boot leaves the window hidden for good.
        await commands.setup();
      }
    })();
  }, [router]);

  return null;
}
