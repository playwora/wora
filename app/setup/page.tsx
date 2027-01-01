"use client";

import { FolderMusicIcon } from "@hugeicons-pro/core-solid-rounded";
import { HugeiconsIcon } from "@hugeicons/react";
import { open } from "@tauri-apps/plugin-dialog";
import { AnimatePresence, motion } from "motion/react";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Mark } from "@/components/ui/mark";
import { Syncing } from "@/components/ui/progress";
import { setLibraryFolders } from "@/lib/db/queries";
import { log } from "@/lib/logger";
import { BLUR_SWAP, REVEAL_ON_MOUNT, revealTiming } from "@/lib/motion";
import { wholePercent } from "@/lib/progress";
import { follow } from "@/lib/scan";
import { license, version } from "@/package.json";

// @hiaaryan: The first thing wora shows: what it is, and the one thing it needs to begin.
export default function Page() {
  const router = useRouter();
  // @hiaaryan: How far the scan has got, and so whether one is running at all.
  const [progress, setProgress] = useState<number>();
  const busy = progress !== undefined;

  const choose = async () => {
    const folders = await open({
      title: "Choose Music Folders",
      multiple: true,
      directory: true,
    });
    if (!folders?.length) return;

    setProgress(0);

    try {
      await follow(folders, wholePercent(setProgress));
      // @hiaaryan: Saved only after a scan succeeds, so a failed one is not remembered.
      await setLibraryFolders(folders);
      router.replace("/albums");
    } catch (error) {
      // @hiaaryan: Logged, and the button comes back below, so setup can be tried again.
      log(`Setup failed: ${error}`, "error");
    } finally {
      setProgress(undefined);
    }
  };

  return (
    <main className="relative flex h-dvh flex-col items-center justify-center gap-12">
      {/* @hiaaryan: Fans open on arrival and sways through the scan. */}
      <Mark reveal loading={busy} className="w-[min(22rem,38vh)]" />

      <motion.div
        {...REVEAL_ON_MOUNT}
        transition={revealTiming(0.4)}
        className="flex flex-col items-center gap-1"
      >
        <p className="text-2xl">Wora</p>
        <p className="font-mono text-xs opacity-30">v{version}</p>
      </motion.div>

      {/* @hiaaryan: One height for the button and the scan that takes its place. */}
      <motion.div
        {...REVEAL_ON_MOUNT}
        transition={revealTiming(0.5)}
        className="flex h-9 items-center"
      >
        <AnimatePresence mode="wait" initial={false}>
          {busy ? (
            <Syncing key="scan" value={progress} />
          ) : (
            <motion.div key="choose" {...BLUR_SWAP}>
              <Button onClick={choose}>
                <HugeiconsIcon icon={FolderMusicIcon} className="size-4" />
                Choose Music Folders
              </Button>
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>

      <p className="absolute bottom-6 font-mono text-xs opacity-30">
        {license}
      </p>
    </main>
  );
}
