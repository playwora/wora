"use client";

import { FolderMusicIcon } from "@hugeicons-pro/core-bulk-rounded";
import { Cancel01Icon, FolderAddIcon } from "@hugeicons-pro/core-solid-rounded";
import { HugeiconsIcon } from "@hugeicons/react";
import { emit } from "@tauri-apps/api/event";
import { open } from "@tauri-apps/plugin-dialog";
import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";

import { CHIP, PageHeader } from "@/components/layout/page-header";
import { LABEL } from "@/components/ui/axis";
import { Mark } from "@/components/ui/mark";
import { Syncing } from "@/components/ui/progress";
import {
  countSongsUnder,
  getLibraryFolders,
  setLibraryFolders,
} from "@/lib/db/queries";
import { useLoad } from "@/lib/load";
import { log } from "@/lib/logger";
import { REVEAL_ON_MOUNT, revealTiming } from "@/lib/motion";
import { wholePercent } from "@/lib/progress";
import { follow, reachable } from "@/lib/scan";
import { useSystem } from "@/lib/system";
import { basename, cn } from "@/lib/utils";
import { author, license, version } from "@/package.json";

// @hiaaryan: Each folder with how much of the library it holds, and whether it is there now.
const load = async () =>
  Promise.all(
    (await getLibraryFolders()).map(async (path) => {
      const both = [countSongsUnder(path), reachable(path)] as const;
      const [songs, here] = await Promise.all(both);
      return { path, songs, here };
    }),
  );

type Folder = Awaited<ReturnType<typeof load>>[number];

// @hiaaryan: Hoisted, so what has not loaded is the same array every render.
const NONE: Folder[] = [];

// @hiaaryan: Where music is read from: any number of folders, added and taken away here.
function Folders() {
  const folders = useLoad("folders", load) ?? NONE;
  const [progress, setProgress] = useState<number>();
  const busy = progress !== undefined;

  // @hiaaryan: Saved, read through, then watched in place of the folders before. Every list
  // reads again after, this one included.
  const change = async (next: string[]) => {
    setProgress(0);

    try {
      await setLibraryFolders(next);
      await follow(next, wholePercent(setProgress));
      await emit("library-change");
    } catch (error) {
      log(`Changing the library folders failed: ${error}`, "error");
    } finally {
      setProgress(undefined);
    }
  };

  const paths = folders.map(({ path }) => path);
  const songs = folders.reduce((sum, folder) => sum + folder.songs, 0);

  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-center gap-6 px-4">
        <h2 className={cn(LABEL, "text-amber-500")}>Music folders</h2>
        <p className={cn(LABEL, "ml-auto text-foreground/30")}>
          {folders.length} folders · {songs} songs
        </p>
        <button
          type="button"
          disabled={busy}
          onClick={async () => {
            const picked = await open({
              title: "Add Music Folders",
              multiple: true,
              directory: true,
            });
            if (picked) void change([...new Set([...paths, ...picked])]);
          }}
          className={CHIP}
        >
          <HugeiconsIcon icon={FolderAddIcon} size={14} />
          Add folder
        </button>
      </div>

      <div className="flex flex-col">
        <AnimatePresence initial={false}>
          {folders.map(({ path, songs, here }, index) => (
            <motion.div
              key={path}
              layout
              {...REVEAL_ON_MOUNT}
              exit={REVEAL_ON_MOUNT.initial}
              transition={revealTiming(index * 0.04)}
              className="flex items-center gap-4 rounded-2xl p-4 hover:bg-foreground/5"
            >
              <HugeiconsIcon
                icon={FolderMusicIcon}
                className={cn("size-5 shrink-0", here || "opacity-30")}
              />

              <div className="w-full overflow-hidden mask-r-from-70%">
                <p className="text-xs text-nowrap">{basename(path)}</p>
                <p className="mt-1 text-xs text-nowrap opacity-50">{path}</p>
              </div>

              <p className="shrink-0 font-mono text-xs text-foreground/50">
                {here ? `${songs} songs` : "Not connected"}
              </p>

              {/* @hiaaryan: The last one stays: with none there is no library to open. */}
              <button
                type="button"
                aria-label={`Remove ${path}`}
                disabled={busy || folders.length === 1}
                onClick={() =>
                  void change(paths.filter((each) => each !== path))
                }
                className="wora-ts shrink-0 cursor-pointer rounded-full p-2 opacity-50 hover:bg-foreground/10 hover:opacity-100 disabled:pointer-events-none disabled:opacity-15"
              >
                <HugeiconsIcon icon={Cancel01Icon} size={14} />
              </button>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>

      <AnimatePresence>
        {busy ? <Syncing value={progress} className="px-4 pt-3" /> : null}
      </AnimatePresence>
    </section>
  );
}

// @hiaaryan: The mark, over what this copy of wora is.
function About() {
  const os = useSystem();
  const facts = { License: license, Credits: author };

  return (
    <motion.aside
      {...REVEAL_ON_MOUNT}
      transition={revealTiming()}
      className="sticky top-15 flex w-2/5 shrink-0 flex-col items-center gap-12"
    >
      <Mark className="w-[min(20rem,35vh)]" />
      <div className="flex flex-col items-center gap-1">
        <p className="text-2xl">Wora</p>
        <p className="font-mono text-xs opacity-30">v{version}</p>
        <p className="font-mono text-xs opacity-30">{os}</p>
      </div>

      <dl className="flex gap-16">
        {Object.entries(facts).map(([name, value]) => (
          <div key={name} className="flex flex-col items-center gap-1">
            <dt className={cn(LABEL, "text-foreground/30")}>{name}</dt>
            <dd className="text-xs">{value}</dd>
          </div>
        ))}
      </dl>
    </motion.aside>
  );
}

// @hiaaryan: What wora is on the left, and a section for each thing that can be set on the
// right, one under another.
export default function Settings() {
  return (
    <div className="flex w-full flex-col gap-12">
      <PageHeader title="Settings" subtitle="Library and about" />

      <div className="flex items-start gap-16">
        <About />
        <div className="flex min-w-0 grow flex-col gap-12">
          <Folders />
        </div>
      </div>
    </div>
  );
}
