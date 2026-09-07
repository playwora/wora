"use client";

import {
  ArrowDown01Icon,
  ArrowUp01Icon,
} from "@hugeicons-pro/core-bulk-rounded";
import { HugeiconsIcon } from "@hugeicons/react";
import { convertFileSrc } from "@tauri-apps/api/core";
import Image from "next/image";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { commands } from "@/bindings";
import { getSongsByPaths, type QueueSong } from "@/lib/db/queries";
import { convertTime } from "@/lib/utils";

const SLIDE_MS = 1200;
const STAGGER_MS = 60;
const SLIDE_EASE = "cubic-bezier(0.25, 0.4, 0.25, 1)";
const FADE_MS = 1800;
const FADE_EASE = "cubic-bezier(0.25, 0.1, 0.25, 1)";

/** Distance from the card's centre to each marker. */
const LABEL_OFFSET = 45;

/**
 * Air above and below the playing row. Carried in each row's transform rather
 * than as margin on the active one: a margin would change two rows' layout
 * positions the moment the index moved, and they would jump that far instantly
 * while the shared slide was still running. As a transform it is just more
 * distance for the existing transition to cover.
 */
const ACTIVE_SPACING = 32;

/**
 * An overlay, never a list item: a label in the flow would move every row below
 * it whenever the playing index changed. It rides in the gap that
 * `ACTIVE_SPACING` opens around the playing row.
 */
function Marker({
  label,
  icon,
  style,
}: {
  label: string;
  icon: typeof ArrowUp01Icon;
  style: React.CSSProperties;
}) {
  return (
    <div
      aria-hidden
      style={style}
      className="pointer-events-none absolute left-0 flex items-center gap-1.5 pl-4 font-mono text-xs text-foreground/30"
    >
      <HugeiconsIcon icon={icon} size={12} />
      {label}
    </div>
  );
}

function Row({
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
      className="flex w-full items-center gap-3 rounded-2xl px-4 py-2"
    >
      <div className="relative aspect-square size-12 shrink-0">
        <Image
          src={song?.cover ? convertFileSrc(song.cover) : "/album.png"}
          alt=""
          fill
          className="rounded-xl"
        />
      </div>
      <div className="flex w-full flex-col overflow-hidden mask-r-from-50% mask-r-to-90% text-nowrap">
        <p className="flex items-center gap-2 text-xs font-medium text-foreground">
          {song?.name ?? path.split("/").pop()}
        </p>
        <p className="text-xs text-foreground/50">
          {song?.artist ?? "Unknown Artist"}
        </p>
        <p className="mt-1.5 shrink-0 font-mono text-[10px] text-foreground/30">
          {convertTime(song?.duration)}
        </p>
      </div>
    </div>
  );
}

export function Queue({
  open,
  currentPath,
}: {
  open: boolean;
  currentPath?: string;
}) {
  const [paths, setPaths] = useState<string[]>([]);
  const [index, setIndex] = useState(0);
  const [songs, setSongs] = useState<Map<string, QueueSong>>(new Map());
  const [offset, setOffset] = useState(0);

  const container = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const rows = useRef<(HTMLDivElement | null)[]>([]);
  // The first placement after opening has to land without a transition, or the
  // column slides in from wherever it happened to be. Only movement after that
  // is worth animating.
  const [animated, setAnimated] = useState(false);
  // Identifies the queue itself, so a replacement can be told apart from the
  // index simply moving along the same one.
  const queueKey = useRef("");

  useLayoutEffect(() => {
    if (!open) return;

    let cancelled = false;

    (async () => {
      const response = await commands.queue();
      // An error here only means nothing has played yet, which is an empty queue.
      const snapshot =
        response.status === "ok" ? response.data : { paths: [], index: 0 };
      const found = await getSongsByPaths([...new Set(snapshot.paths)]);
      if (cancelled) return;

      // A different queue means new rows mounting from scratch, so they get the
      // same instant placement an open does rather than sliding in from the
      // outgoing album's offset.
      const key = snapshot.paths.join("\u0000");
      if (key !== queueKey.current) {
        queueKey.current = key;
        setAnimated(false);
      }

      setPaths(snapshot.paths);
      setIndex(snapshot.index);
      setSongs(new Map(found.map((row) => [row.path ?? "", row])));
    })();

    return () => {
      cancelled = true;
    };
  }, [open, currentPath]);

  // The card only hides, it never unmounts, so closing has to put this back or
  // the next open would slide in from the last track's position.
  useEffect(() => {
    if (!open) return;

    return () => setAnimated(false);
  }, [open]);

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

      // Tied to an actual placement, not to the effect running: the first pass
      // happens before the rows exist and bails out above, so enabling here
      // would leave the real placement animated.
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => setAnimated(true));
    };

    centre();

    // Rows resolve from the database after mount, so the column grows under us.
    const observer = new ResizeObserver(centre);
    observer.observe(box);
    if (list.current) observer.observe(list.current);

    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [open, index, paths]);

  return (
    <div
      ref={container}
      // Restarts each time the panel leaves `display: none`, so the card fades
      // in on open the way the lyrics view does — while the rows themselves
      // stay put, since opacity is not layout.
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
              // Pushed clear of the playing row, which itself stays on `offset`.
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

      {index > 0 ? (
        <Marker
          label="History"
          icon={ArrowUp01Icon}
          style={{ bottom: `calc(50% + ${LABEL_OFFSET}px)` }}
        />
      ) : null}

      {index < paths.length - 1 ? (
        <Marker
          label="Up Next"
          icon={ArrowDown01Icon}
          style={{ top: `calc(50% + ${LABEL_OFFSET}px)` }}
        />
      ) : null}
    </div>
  );
}
