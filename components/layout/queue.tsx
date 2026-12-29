"use client";

import {
  ArrowDown01Icon,
  ArrowUp01Icon,
} from "@hugeicons-pro/core-bulk-rounded";
import { HugeiconsIcon } from "@hugeicons/react";
import Image from "next/image";
import { memo, useEffect, useLayoutEffect, useRef, useState } from "react";

import { commands } from "@/bindings";
import { Notice } from "@/components/ui/notice";
import { getSongsByPaths, type QueueSong } from "@/lib/db/queries";
import { useTauriEvent } from "@/lib/events";
import { log } from "@/lib/logger";
import { useRepeat, useShuffle } from "@/lib/playback";
import { artSrc, convertTime } from "@/lib/utils";

const SLIDE_MS = 1200;
const STAGGER_MS = 60;
const SLIDE_EASE = "cubic-bezier(0.25, 0.4, 0.25, 1)";
const FADE_MS = 1800;
const FADE_EASE = "cubic-bezier(0.25, 0.1, 0.25, 1)";

// @hiaaryan: Distance from the card's centre to each marker.
const LABEL_OFFSET = 45;

const LABEL_HIDE_MS = 150;
const LABEL_SHOW_MS = 300;
const LABEL_RETURN_MS = 800;
const LABEL_BLUR = 3;

// @hiaaryan: Air around the playing row, in the transform: as margin it would jerk two rows per index change.
const ACTIVE_SPACING = 32;

// @hiaaryan: An overlay, never a list item: in the flow it would shift every row below on each change.
function Marker({
  label,
  icon,
  hidden,
  style,
}: {
  label: string;
  icon: typeof ArrowUp01Icon;
  hidden: boolean;
  style: React.CSSProperties;
}) {
  return (
    <div
      aria-hidden
      style={{
        ...style,
        opacity: hidden ? 0 : 1,
        filter: hidden ? "blur(" + LABEL_BLUR + "px)" : "blur(0px)",
        transitionProperty: "opacity, filter",
        transitionDuration: (hidden ? LABEL_HIDE_MS : LABEL_SHOW_MS) + "ms",
        transitionTimingFunction: hidden ? "ease-in" : "var(--ease-out)",
      }}
      className="pointer-events-none absolute left-0 flex items-center gap-1.5 pl-4 font-mono text-xs text-foreground/30"
    >
      <HugeiconsIcon icon={icon} size={12} />
      {label}
    </div>
  );
}

// @hiaaryan: Memoised: the column re-renders whenever the shared offset moves, but a row's own
// props only change when it becomes the playing one.
const Row = memo(function Row({
  song,
  path,
  active,
}: {
  song?: QueueSong;
  path: string;
  active: boolean;
}) {
  return (
    <div
      style={{
        opacity: active ? 1 : 0.4,
        transitionProperty: "opacity",
        transitionDuration: `${FADE_MS}ms`,
        transitionTimingFunction: FADE_EASE,
      }}
      className="flex w-full items-center gap-3 px-4 py-2"
    >
      <div className="relative size-12 shrink-0">
        <Image src={artSrc(song?.cover)} alt="" fill className="rounded-xl" />
      </div>
      <div className="flex w-full flex-col overflow-hidden mask-r-from-50% mask-r-to-90% text-nowrap">
        <p className="text-xs font-medium">
          {song?.name ?? path.split("/").pop()}
        </p>
        <p className="text-xs text-foreground/50">
          {song?.artist ?? "Unknown Artist"}
        </p>
        <p className="mt-1.5 font-mono text-[10px] text-foreground/30">
          {convertTime(song?.duration)}
        </p>
      </div>
    </div>
  );
});

// @hiaaryan: Memoised: the player above re-renders every second for the seek bar, and this
// was restyling every row of the queue each time for props that had not changed.
export const Queue = memo(function Queue({
  open,
  currentPath,
}: {
  open: boolean;
  currentPath?: string;
}) {
  const shuffling = useShuffle();
  const repeat = useRepeat();
  // @hiaaryan: Counts the tracks added to the end, each a reason to read the queue again.
  const [added, setAdded] = useState(0);
  useTauriEvent("queue-change", () => setAdded((count) => count + 1));
  const [paths, setPaths] = useState<string[]>([]);
  const [index, setIndex] = useState(0);
  const [songs, setSongs] = useState<Map<string, QueueSong>>(new Map());
  const [offset, setOffset] = useState(0);

  const container = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const rows = useRef<(HTMLDivElement | null)[]>([]);
  // @hiaaryan: The first placement after opening must not transition, or the column slides in.
  const [animated, setAnimated] = useState(false);
  // @hiaaryan: Markers name a boundary that means nothing mid-slide, so they step out while it travels.
  const [shifting, setShifting] = useState(false);
  const [placedIndex, setPlacedIndex] = useState(0);
  // @hiaaryan: Identifies the queue, so a replacement is told apart from the index moving.
  const queueKey = useRef("");

  useLayoutEffect(() => {
    if (!open) return;

    let cancelled = false;

    (async () => {
      try {
        const response = await commands.queue();
        // @hiaaryan: An error here only means nothing has played yet, which is an empty queue.
        const snapshot =
          response.status === "ok" ? response.data : { paths: [], index: 0 };
        const found = await getSongsByPaths([...new Set(snapshot.paths)]);
        if (cancelled) return;

        // @hiaaryan: A new queue mounts new rows, so they get the instant placement an open does.
        const key = snapshot.paths.join("\u0000");
        if (key !== queueKey.current) {
          queueKey.current = key;
          setAnimated(false);
        }

        setPaths(snapshot.paths);
        setIndex(snapshot.index);
        setSongs(new Map(found.map((row) => [row.path ?? "", row])));
      } catch (error) {
        // @hiaaryan: A failed lookup leaves the card empty rather than rejecting unhandled.
        log(`Queue failed to load: ${error}`, "error");
      }
    })();

    return () => {
      cancelled = true;
    };
    // @hiaaryan: The last three change the queue under the same track, so it is read again.
  }, [open, currentPath, shuffling, repeat, added]);

  // @hiaaryan: The card hides but never unmounts, so closing has to reset this.
  useEffect(() => {
    if (!open) return;

    return () => setAnimated(false);
  }, [open]);

  useEffect(() => {
    if (!shifting) return;

    const settled = window.setTimeout(
      () => setShifting(false),
      LABEL_RETURN_MS,
    );

    return () => window.clearTimeout(settled);
  }, [shifting, offset]);

  useLayoutEffect(() => {
    const box = container.current;
    if (!open || !box) return;

    let frame = 0;

    const centre = () => {
      const anchor = rows.current[index];
      if (!anchor || box.clientHeight === 0) return;

      setOffset(
        box.clientHeight / 2 - anchor.clientHeight / 2 - anchor.offsetTop,
      );

      // @hiaaryan: Tied to a real placement: earlier passes bail out before the rows exist.
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => setAnimated(true));
    };

    centre();

    // @hiaaryan: Rows resolve from the database after mount, so the column grows under us.
    const observer = new ResizeObserver(centre);
    observer.observe(box);
    if (list.current) observer.observe(list.current);

    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [open, index, paths]);

  // @hiaaryan: Raised during render: a marker appearing with this shift would else mount visible, then hide.
  if (index !== placedIndex) {
    setPlacedIndex(index);
    if (animated) setShifting(true);
  }

  return (
    <div
      ref={container}
      // @hiaaryan: Restarts whenever the panel leaves `display: none`, so the card fades in on open.
      className="relative h-full w-full animate-in overflow-hidden duration-500 fade-in-0"
    >
      <div ref={list} className="flex w-full flex-col gap-2">
        {paths.map((path, position) => (
          <div
            key={`${position}-${path}`}
            ref={(element) => {
              rows.current[position] = element;
            }}
            style={{
              // @hiaaryan: Pushed clear of the playing row, which itself stays on `offset`.
              transform: `translateY(${
                offset +
                (position === index
                  ? 0
                  : position < index
                    ? -ACTIVE_SPACING
                    : ACTIVE_SPACING)
              }px)`,
              transitionProperty: "transform",
              transitionDuration: animated ? `${SLIDE_MS}ms` : "0ms",
              transitionDelay: animated
                ? `${Math.abs(index - position) * STAGGER_MS}ms`
                : "0ms",
              transitionTimingFunction: SLIDE_EASE,
            }}
          >
            <Row
              path={path}
              song={songs.get(path)}
              active={position === index}
            />
          </div>
        ))}
      </div>

      {/* @hiaaryan: Only before anything has played: with a track on, no rows is not read yet. */}
      {currentPath || paths.length ? null : (
        <Notice>Your queue is empty. Play a song to fill it.</Notice>
      )}

      {index > 0 ? (
        <Marker
          label="History"
          icon={ArrowUp01Icon}
          hidden={shifting}
          style={{ bottom: `calc(50% + ${LABEL_OFFSET}px)` }}
        />
      ) : null}

      {index < paths.length - 1 ? (
        <Marker
          label="Up Next"
          icon={ArrowDown01Icon}
          hidden={shifting}
          style={{ top: `calc(50% + ${LABEL_OFFSET}px)` }}
        />
      ) : null}
    </div>
  );
});
