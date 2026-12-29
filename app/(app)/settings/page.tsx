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
import { Progress } from "@/components/ui/progress";
import { Switch } from "@/components/ui/switch";
import {
  countSongsUnder,
  getLibraryFolders,
  setLibraryFolders,
} from "@/lib/db/queries";
import { setLite, useLite } from "@/lib/effects";
import { useLoad } from "@/lib/load";
import { log } from "@/lib/logger";
import { BLUR_SWAP, REVEAL_ON_MOUNT, revealTiming } from "@/lib/motion";
import { wholePercent } from "@/lib/progress";
import { follow, reachable } from "@/lib/scan";
import { cn } from "@/lib/utils";
import { version } from "@/package.json";

// @hiaaryan: Each folder with how much of the library it holds, and whether it is there now.
const load = async () =>
  Promise.all(
    (await getLibraryFolders()).map(async (path) => ({
      path,
      songs: await countSongsUnder(path),
      here: await reachable(path),
    })),
  );

type Folder = Awaited<ReturnType<typeof load>>[number];

// @hiaaryan: Hoisted, so what has not loaded is the same array every render.
const NONE: Folder[] = [];

const SEPARATOR = /[\\/]/;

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
      <div className="flex items-center justify-between gap-6 px-4">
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
          className={cn(
            CHIP,
            "disabled:pointer-events-none disabled:opacity-40",
          )}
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
                <p className="text-xs text-nowrap">
                  {path.split(SEPARATOR).findLast(Boolean)}
                </p>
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
        {busy ? (
          <motion.div
            {...BLUR_SWAP}
            className="flex w-64 items-center gap-4 px-4 pt-3 text-xs"
          >
            <span className="text-nowrap opacity-50">
              Synchronizing Library
            </span>
            <Progress className="w-full" value={progress} />
          </motion.div>
        ) : null}
      </AnimatePresence>
    </section>
  );
}

// @hiaaryan: How much the app asks of the graphics card. The words are the switch's label,
// so the row turns it; a button, as Base UI asks of a switch labelled from beside it.
function Effects() {
  const lite = useLite();

  return (
    <section className="flex flex-col gap-3">
      <h2 className={cn(LABEL, "px-4 text-amber-500")}>Effects</h2>
      <div className="flex items-center gap-4 rounded-2xl p-4 hover:bg-foreground/5">
        <label htmlFor="lite" className="w-full cursor-pointer">
          <p className="text-xs">Reduced effects</p>
          <p className="mt-1 text-xs opacity-50">
            No blur behind panels or in reveals, for a system that draws it
            slowly.
          </p>
        </label>
        <Switch
          id="lite"
          nativeButton
          render={<button type="button" aria-label="Reduced effects" />}
          checked={lite}
          onCheckedChange={setLite}
        />
      </div>
    </section>
  );
}

// @hiaaryan: A section for each thing that can be set, one under another.
export default function Settings() {
  return (
    <div className="flex w-full flex-col gap-12">
      <PageHeader title="Settings" subtitle={`Wora ${version}`} />
      <Folders />
      <Effects />
    </div>
  );
}
