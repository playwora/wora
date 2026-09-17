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
import { scan } from "@/lib/scan";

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

// @hiaaryan: Boots the app behind the splashscreen, then routes and reveals the window.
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
          // @hiaaryan: Decided before the scan: a library that exists is a library, even if
          // rescanning it throws. Otherwise one bad file sends you back to first-run setup.
          destination = "/albums";

          // @hiaaryan: Rescanned every launch: `scan` clears both tables, so files
          // added since last time appear and deleted ones stop being listed.
          await scan(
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
