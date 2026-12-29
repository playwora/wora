"use client";

import { motion } from "motion/react";
import { useMemo } from "react";

import { PageHeader } from "@/components/layout/page-header";
import { TrackList } from "@/components/layout/track-list";
import { Notice, PAGE } from "@/components/ui/notice";
import { getAllSongs, type LibrarySong } from "@/lib/db/queries";
import { useLoad } from "@/lib/load";
import { arrive } from "@/lib/motion";
import { convertTime } from "@/lib/utils";

// @hiaaryan: Hoisted, so an unloaded list is the same array every render.
const NONE: LibrarySong[] = [];

export default function Songs() {
  const loaded = useLoad("songs", getAllSongs);
  const songs = loaded ?? NONE;
  // @hiaaryan: Summed once for the library, not on every render.
  const total = useMemo(
    () => songs.reduce((sum, song) => sum + (song.duration ?? 0), 0),
    [songs],
  );

  return (
    <div className="relative flex min-h-full w-full flex-col gap-10">
      <PageHeader
        title="Songs"
        subtitle={`${songs.length} songs · ${convertTime(total)}`}
      />

      <motion.div {...arrive(loaded !== undefined)}>
        <TrackList songs={songs} />
      </motion.div>

      {/* @hiaaryan: Only once read: before that, none is not yet known to be none. */}
      {loaded?.length === 0 ? (
        <Notice className={PAGE}>
          No songs yet. Add music to your library folder.
        </Notice>
      ) : null}
    </div>
  );
}
