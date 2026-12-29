"use client";

import { PlayIcon, StopIcon } from "@hugeicons-pro/core-solid-rounded";
import { HugeiconsIcon } from "@hugeicons/react";
import { AnimatePresence, motion } from "motion/react";
import { useMemo, useState } from "react";

import { type Analysis, commands } from "@/bindings";
import { CHIP, PageHeader } from "@/components/layout/page-header";
import { TrackList } from "@/components/layout/track-list";
import { Axis, LABEL, ladder, type Mark, percent } from "@/components/ui/axis";
import { Mark as Logo } from "@/components/ui/mark";
import { Notice, PAGE } from "@/components/ui/notice";
import {
  getAllSongs,
  getLibraryFolders,
  type LibrarySong,
} from "@/lib/db/queries";
import { useTauriEvent } from "@/lib/events";
import { useLoad } from "@/lib/load";
import { REVEAL_ON_MOUNT, revealTiming } from "@/lib/motion";
import { cn } from "@/lib/utils";

// @hiaaryan: Treble that ends under this is an encoder's doing, as the scope judges it too.
const LOSSY = 19500;

const kilohertz = (rate: number) => `${rate / 1000} kHz`;

// @hiaaryan: What can be wrong with a file: why, which ones, what to say of each, and what
// makes one worse than another, smallest first.
const FINDINGS: {
  name: string;
  why: string;
  test: (heard: Analysis) => boolean;
  note: (heard: Analysis) => string;
  worst: (heard: Analysis) => number;
}[] = [
  {
    name: "Likely lossy",
    why: "Lossless files whose treble stops where an encoder cuts it, under 19.5 kHz.",
    test: ({ lossless, cutoff }) => lossless && cutoff > 0 && cutoff < LOSSY,
    note: ({ cutoff }) => `Ends at ${kilohertz(cutoff)}`,
    worst: ({ cutoff }) => cutoff,
  },
  {
    name: "Likely upsampled",
    why: "Hi-res files with nothing in the octaves their sample rate was bought for.",
    test: ({ lossless, cutoff, rate }) =>
      lossless && cutoff >= LOSSY && cutoff < 0.3 * rate,
    note: ({ cutoff, rate }) =>
      `Ends at ${kilohertz(cutoff)} of ${kilohertz(rate / 2)}`,
    worst: ({ cutoff, rate }) => cutoff / rate,
  },
  {
    name: "Padded",
    why: "24 bit files in which every sample is a 16 bit one, with empty bits under it.",
    test: ({ padded }) => padded,
    note: () => "16 bit inside",
    worst: () => 0,
  },
  {
    name: "Clipped",
    why: "Tracks that sit at full scale for three samples or more, and how often.",
    test: ({ clipped }) => clipped > 0,
    note: ({ clipped }) => `${clipped} times`,
    worst: ({ clipped }) => -clipped,
  },
  // @hiaaryan: Under 8 is where the DR database starts marking an album red.
  {
    name: "Crushed",
    why: "Tracks with a dynamic range under 8, mastered loud at the cost of their peaks.",
    test: ({ range }) => (range ?? 0) < 8,
    note: ({ range }) => `DR ${Math.round(range ?? 0)}`,
    worst: ({ range }) => range ?? 0,
  },
];

type Row = LibrarySong & { note: string };

// @hiaaryan: Every finding's songs, worst first, and the two figures every file has.
function read(heard: [string, Analysis][], songs: LibrarySong[]) {
  const known = new Map(songs.map((song) => [song.path, song]));
  // @hiaaryan: A file that could not be decoded was heard as silence, and says nothing.
  const sound = heard.flatMap(([path, each]) =>
    each.peak ? { path, ...each } : [],
  );

  return {
    ranges: sound.map(({ range }) => range ?? 0),
    levels: sound.map(({ loudness }) => loudness ?? 0),
    findings: FINDINGS.map(({ test, note, worst }) =>
      sound
        .filter(test)
        .sort((a, b) => worst(a) - worst(b))
        .flatMap((each): Row | [] => {
          const song = known.get(each.path);
          return song ? { ...song, note: note(each) } : [];
        }),
    ),
  };
}

// @hiaaryan: The line every figure here stands on. It runs on past both end ticks and fades.
function Ruler({ marks, lit }: { marks: Mark[]; lit?: number }) {
  return (
    <div className="relative h-px">
      <span className="absolute -inset-x-8 inset-y-0 bg-foreground/15 mask-x-from-[calc(100%-2rem)]" />
      <Axis side="below" marks={marks} lit={lit} />
    </div>
  );
}

// @hiaaryan: How the library spreads over one figure: a stem on each tick of the ruler, as
// tall as the files that round to it are many. What lies past an end stands on that end.
function Spread({
  name,
  unit,
  values,
  low,
  high,
  delay,
}: {
  name: string;
  unit: string;
  values: number[];
  low: number;
  high: number;
  delay: number;
}) {
  const counts = Array.from({ length: high - low + 1 }, () => 0);
  for (const value of values)
    counts[Math.min(Math.max(Math.round(value), low), high) - low] += 1;

  const most = Math.max(...counts);
  const middle = values.toSorted((a, b) => a - b)[values.length >> 1];

  return (
    <motion.section
      {...REVEAL_ON_MOUNT}
      transition={revealTiming(delay)}
      className="flex flex-col gap-8"
    >
      <div className="flex items-baseline justify-between">
        <h2 className={cn(LABEL, "text-amber-500")}>{name}</h2>
        <p className={cn(LABEL, "text-foreground/40")}>
          Median
          <span className="mx-2 text-2xl tracking-normal text-foreground">
            {Math.round(middle)}
          </span>
          {unit}
        </p>
      </div>

      <div className="mx-8 mb-10">
        <div className="relative h-24">
          {counts.map((count, step) => (
            // @hiaaryan: A box of no width, as a tick is, so the stem centres with no transform.
            <div
              key={step}
              className="absolute inset-y-0 flex w-0 flex-col items-center justify-end"
              style={{ left: percent(step / (high - low)) }}
            >
              <span
                className="w-[3px] shrink-0 rounded-t-full bg-foreground/70 transition-[height] duration-500 ease-out"
                style={{ height: percent(count / most) }}
              />
            </div>
          ))}
        </div>
        <Ruler marks={ladder(low, high, high - low, 4)} />
      </div>
    </motion.section>
  );
}

// @hiaaryan: How far a run has got, as the info window marks a rate: a dot on the ruler and
// every tick behind it lit.
const RUN = ladder(0, 100, 20, 5);

// @hiaaryan: Veiled from the bottom up, small and faint, which costs a repaint of the veiled
// part and no layout.
const SHUT = { clipPath: "inset(0 0 100% 0)", opacity: 0, scale: 0.9 };

export default function Audit() {
  const [progress, setProgress] = useState({ done: 0, of: 0 });
  useTauriEvent("analysis", setProgress);

  // @hiaaryan: Read as a run starts and ends and every eighth file between, so the page fills
  // in as the run goes. The songs are read once and matched to each reading here.
  const hearing = progress.of > 0;
  const heard = useLoad(`${hearing} ${progress.done >> 3}`, commands.audit);
  const songs = useLoad("songs", getAllSongs);
  const found = useMemo(
    () => (heard && songs ? read(heard, songs) : undefined),
    [heard, songs],
  );
  const share = hearing ? progress.done / progress.of : 0;

  // @hiaaryan: Until one is picked, the first finding that has anything in it.
  const [picked, setPicked] = useState<number>();
  const first = found?.findings.findIndex((rows) => rows.length) ?? -1;
  const shown = picked ?? first;
  const rows = found?.findings[shown];

  return (
    <div className="relative flex min-h-full w-full flex-col gap-12">
      <div className="relative">
        <div className="flex items-end justify-between">
          <PageHeader
            title="Audit"
            subtitle={
              hearing
                ? `Hearing ${progress.done + 1} of ${progress.of} files`
                : `${found?.ranges.length ?? 0} files heard`
            }
          />
          {/* @hiaaryan: Only ever run from here: it hears files that are new or changed, on one
              core, and stopping keeps what it has heard. */}
          <button
            type="button"
            onClick={async () =>
              void commands.analyse(hearing ? [] : await getLibraryFolders())
            }
            className={CHIP}
          >
            <HugeiconsIcon icon={hearing ? StopIcon : PlayIcon} size={14} />
            {hearing ? "Stop" : "Run audit"}
          </button>
        </div>

        {/* @hiaaryan: A run opens the page with the mark at work over how far it has got. It
            takes its room at once and is unveiled, so no frame of it lays the page out. */}
        <AnimatePresence mode="popLayout">
          {hearing ? (
            <motion.div
              initial={SHUT}
              animate={{ clipPath: "inset(0 0 0% 0)", opacity: 1, scale: 1 }}
              exit={SHUT}
              transition={revealTiming()}
            >
              <div className="flex flex-col items-center gap-12 pt-12">
                <Logo working className="w-56" />
                <div className="relative mx-8 mb-10 self-stretch">
                  <span
                    className="absolute top-1/2 z-10 size-1.5 -translate-1/2 rounded-full bg-foreground transition-[left] duration-500 ease-out"
                    style={{ left: percent(share) }}
                  />
                  <Ruler marks={RUN} lit={Math.floor(share * 20) + 1} />
                </div>
              </div>
            </motion.div>
          ) : null}
        </AnimatePresence>
      </div>

      {/* @hiaaryan: Slid by a transform to where the room above puts it, in step with the veil. */}
      {found?.ranges.length ? (
        <motion.div
          layout="position"
          transition={revealTiming()}
          className="flex flex-col gap-12"
        >
          <div className="grid grid-cols-2 gap-x-16">
            <Spread
              name="Dynamic range"
              unit="DR"
              values={found.ranges}
              low={0}
              high={20}
              delay={0.08}
            />
            <Spread
              name="Loudness"
              unit="LUFS"
              values={found.levels}
              low={-24}
              high={0}
              delay={0.16}
            />
          </div>

          {/* @hiaaryan: The findings as an index: how many of each, and a line under the one
              whose songs are listed below. */}
          <div className="flex flex-col gap-6">
            <div className="flex border-b border-foreground/10">
              {FINDINGS.map(({ name }, index) => (
                <button
                  key={name}
                  type="button"
                  disabled={!found.findings[index].length}
                  onClick={() => setPicked(index)}
                  className={cn(
                    "wora-ts relative flex flex-1 cursor-pointer flex-col gap-2 pb-5 text-left disabled:cursor-default disabled:opacity-25",
                    index === shown ||
                      "text-foreground/40 hover:text-foreground",
                  )}
                >
                  <span className="font-mono text-2xl">
                    {found.findings[index].length}
                  </span>
                  <span className={LABEL}>{name}</span>
                  {index === shown ? (
                    <motion.span
                      layoutId="finding"
                      className="absolute inset-x-0 -bottom-px h-0.5 rounded-full bg-foreground"
                    />
                  ) : null}
                </button>
              ))}
            </div>

            {rows ? (
              <>
                <p className="px-4 text-xs text-foreground/50">
                  {FINDINGS[shown].why}
                </p>
                {/* @hiaaryan: Keyed, so another finding's rows reveal as a fresh list. */}
                <TrackList key={shown} songs={rows} />
              </>
            ) : (
              <p className="px-4 text-xs text-foreground/50">
                Nothing to report: every file heard is what it says it is.
              </p>
            )}
          </div>
        </motion.div>
      ) : hearing || !found ? null : (
        <Notice className={PAGE}>
          Nothing heard yet. Run the audit to measure every file.
        </Notice>
      )}
    </div>
  );
}
