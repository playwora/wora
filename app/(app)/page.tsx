"use client";

import { emit } from "@tauri-apps/api/event";
import { useRouter } from "next/navigation";
import { useEffect } from "react";

import { commands } from "@/bindings";
import { migrate } from "@/lib/db/migrate";
import { db } from "@/lib/db/proxy";
import { getLibraryFolders } from "@/lib/db/queries";
import { log } from "@/lib/logger";
import { wholePercent } from "@/lib/progress";
import { follow, reachable } from "@/lib/scan";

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

        // @hiaaryan: One folder still there is a library; drives that are away are waited for.
        const folders = await getLibraryFolders();
        if ((await Promise.all(folders.map(reachable))).some(Boolean)) {
          // @hiaaryan: Decided before the scan, or one bad file sends an existing library back to
          // first-run setup.
          destination = "/albums";

          // @hiaaryan: Caught up with what changed while shut, then watched until the app quits.
          await follow(
            folders,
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
