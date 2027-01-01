"use client";

import { Delete01Icon } from "@hugeicons-pro/core-bulk-rounded";
import {
  ArrowDown01Icon,
  ArrowUp01Icon,
} from "@hugeicons-pro/core-solid-rounded";
import { HugeiconsIcon } from "@hugeicons/react";
import Image from "next/image";
import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { commands } from "@/bindings";
import { Mosaic } from "@/components/ui/cover";
import { Notice } from "@/components/ui/notice";
import { getSongsByPaths, type QueueSong } from "@/lib/db/queries";
import { useTauriEvent } from "@/lib/events";
import { centred, SLIDE, useFreeScroll, wait } from "@/lib/free-scroll";
import { log } from "@/lib/logger";
import { albumsIn, follow, useRepeat, useShuffle } from "@/lib/playback";
import { artSrc, basename, cn, convertTime } from "@/lib/utils";

const FADE_MS = 1800;
const FADE_EASE = "cubic-bezier(0.25, 0.1, 0.25, 1)";

// @hiaaryan: From the playing row's edge to a marker, which leaves as much on its far side:
// the marker is a 16px line in the middle of the gap and the air around that row.
const LABEL_CLEAR = 12;

const LABEL_HIDE_MS = 150;
const LABEL_SHOW_MS = 300;
const LABEL_RETURN_MS = 800;
const LABEL_BLUR = 3;

// @hiaaryan: Air around the playing row, kept in the transform.
const ACTIVE_SPACING = 32;

// @hiaaryan: How long rows take to close up or make room, and a dropped one to land.
const DROP_MS = 200;
// @hiaaryan: How far a press travels before it is a drag and no longer a click.
const SLOP = 4;

// @hiaaryan: Rows taken up off the list, a song or an album by its header: where they were,
// where they would land and the room they take. Or `gone`, on their way out of the queue.
type Lift = {
  from: number;
  count: number;
  head: boolean;
  to: number;
  span: number;
  drop?: boolean;
  gone?: boolean;
};

// @hiaaryan: Shown over a row still to come, and takes it out. The list hears the click.
const REMOVE = (
  <button
    type="button"
    data-remove
    aria-label="Remove from queue"
    className="absolute top-1/2 right-3 -translate-y-1/2 cursor-pointer p-1 text-red-500 opacity-0 transition-opacity duration-200 ease-out group-hover/row:opacity-60 hover:opacity-100! focus-visible:opacity-100"
  >
    <HugeiconsIcon icon={Delete01Icon} size={14} />
  </button>
);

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
  const ms = hidden ? LABEL_HIDE_MS : LABEL_SHOW_MS;

  return (
    <div
      aria-hidden
      style={{
        ...style,
        opacity: hidden ? 0 : 1,
        filter: hidden ? "blur(" + LABEL_BLUR + "px)" : "blur(0px)",
        // @hiaaryan: Where it stands changes only once it has stepped out, never in view.
        transitionProperty: "opacity, filter, bottom",
        transitionDuration: `${ms}ms, ${ms}ms, 0ms`,
        transitionDelay: `0ms, 0ms, ${LABEL_HIDE_MS}ms`,
        transitionTimingFunction: hidden ? "ease-in" : "var(--ease-out)",
      }}
      className="pointer-events-none absolute left-14.5 flex items-center gap-1.5 font-mono text-xs text-foreground/75"
    >
      <HugeiconsIcon icon={icon} size={12} />
      {label}
    </div>
  );
}

// @hiaaryan: A row's cover and words, lit while it is the one playing, or holds it.
const lit = (on: boolean): React.CSSProperties => ({
  opacity: on ? 1 : 0.4,
  transitionProperty: "opacity",
  transitionDuration: `${FADE_MS}ms`,
  transitionTimingFunction: FADE_EASE,
});

const ROW = "group/row relative flex w-full items-center gap-3 px-4 py-2";
const WORDS =
  "flex w-full flex-col overflow-hidden mask-r-from-50% mask-r-to-90% text-nowrap";
const SMALL = "mt-1.5 font-mono text-[10px] text-foreground/30";
// @hiaaryan: A queued album's line, down the middle of where a cover goes, lit with its
// row. Solid, never see-through, to be seen over any cover's colours.
const INK =
  "border-neutral-500 transition-colors duration-1000 ease-out group-data-active/row:border-neutral-300";
const LINE = `absolute w-px border-l ${INK}`;

// @hiaaryan: Memoised: the column re-renders whenever the shared offset moves, but a row's own
// props only change when it becomes the playing one.
const Row = memo(function Row({
  song,
  path,
  active,
  branch,
  cutAbove,
  cutBelow,
  removable,
}: {
  song?: QueueSong;
  path: string;
  active: boolean;
  removable: boolean;
  // @hiaaryan: In a queued album, where a song's own cover would be: a branch off the line
  // that runs down from the album's cover, which ends at the last of them.
  branch?: "on" | "end";
  // @hiaaryan: The playing row stands apart, and the line fades out toward the space
  // either side of it, where the markers are.
  cutAbove?: boolean;
  cutBelow?: boolean;
}) {
  return (
    <div data-active={active || undefined} className={ROW}>
      {branch ? (
        // @hiaaryan: A cover's own size, so the row is as any other; the lines hang off the
        // row, into the gaps either side of it, and fade toward a marker.
        <div aria-hidden className="size-12 shrink-0">
          <div
            className={cn(
              "wora-branch absolute -inset-y-2 left-10 w-6",
              cutAbove && "[--fade-t:60%]",
              cutBelow && "[--fade-b:60%]",
            )}
          >
            {branch === "on" ? (
              <span
                className={cn(
                  LINE,
                  // @hiaaryan: From where the branch above it starts to curve away.
                  "top-[calc(50%-0.75rem)]",
                  cutBelow ? "bottom-0" : "bottom-2",
                )}
              />
            ) : null}
            <span
              className={cn(
                "absolute inset-x-0 top-0 bottom-1/2 rounded-bl-xl border-b border-l",
                INK,
              )}
            />
          </div>
        </div>
      ) : (
        <div style={lit(active)} className="relative size-12 shrink-0">
          <Image src={artSrc(song?.cover)} alt="" fill className="rounded-xl" />
        </div>
      )}
      <div style={lit(active)} className={WORDS}>
        <p className="text-xs font-medium">{song?.name ?? basename(path)}</p>
        <p className="text-xs text-foreground/50">
          {song?.artist ?? "Unknown Artist"}
        </p>
        <p className={SMALL}>{convertTime(song?.duration)}</p>
      </div>
      {removable ? REMOVE : null}
    </div>
  );
});

// @hiaaryan: What a queued album opens with: its cover, once, and how much of it follows.
// A playlist, which is what `covers` makes it, opens with its own art and no artist.
const Album = memo(function Album({
  name,
  size,
  covers,
  song,
  active,
  removable,
}: {
  name: string;
  size: number;
  covers?: string[];
  song?: QueueSong;
  active: boolean;
  removable: boolean;
}) {
  return (
    <div className={ROW}>
      <div style={lit(active)} className="relative size-12 shrink-0">
        {covers ? (
          <Mosaic
            covers={covers}
            className="size-full gap-0.5 rounded-xl p-0.5 *:rounded-md"
          />
        ) : (
          <Image src={artSrc(song?.cover)} alt="" fill className="rounded-xl" />
        )}
      </div>
      <div style={lit(active)} className={WORDS}>
        <p className="text-xs font-medium">{name}</p>
        {covers ? null : (
          <p className="text-xs text-foreground/50">
            {song?.artist ?? "Unknown Artist"}
          </p>
        )}
        <p className={SMALL}>
          {covers ? "Playlist" : "Album"} · {size} songs
        </p>
      </div>
      {removable ? REMOVE : null}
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
  const [lift, setLift] = useState<Lift | null>(null);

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

  // @hiaaryan: The press under way: where it began, the row it is on, and the block of
  // rows that would be dragged with their edges.
  const press = useRef<{
    y: number;
    at: number;
    count: number;
    head: boolean;
    moved: boolean;
    top: number;
    bottom: number;
    span: number;
    from: number;
    mids: number[];
  } | null>(null);
  const landing = useRef(0);
  useEffect(() => () => window.clearTimeout(landing.current), []);

  const ends = useCallback(() => {
    const [box, first] = [container.current, rows.current[0]];
    const last = rows.current[paths.length - 1];
    if (!box || !first || !last) return null;

    return [first, last].map((row) => centred(box, row));
  }, [paths.length]);

  // @hiaaryan: Scrolled by hand like the lyrics, and back on the playing row when left alone.
  const { scrolling, resetting, place, forget, hold, release, back, handlers } =
    useFreeScroll(container, list, ends);
  const loose = scrolling && !resetting;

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

        // @hiaaryan: A lift was measured on the queue before this one, so it is let go.
        press.current = null;
        window.clearTimeout(landing.current);
        setLift(null);

        // @hiaaryan: A new queue mounts new rows, so they get the instant placement an open does.
        const key = snapshot.paths.join("\u0000");
        if (key !== queueKey.current) {
          queueKey.current = key;
          setAnimated(false);
        }

        setPaths(snapshot.paths);
        setIndex(snapshot.index);
        // @hiaaryan: A song already shown keeps its object, so its row does not render again.
        setSongs(
          (last) =>
            new Map(
              found.map((row) => {
                const path = row.path ?? "";
                return [path, last.get(path) ?? row];
              }),
            ),
        );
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
  }, [shifting, index]);

  useLayoutEffect(() => {
    const box = container.current;
    if (!open || !box) return;

    let frame = 0;

    const centre = () => {
      const anchor = rows.current[index];
      forget();
      if (!anchor || box.clientHeight === 0) return;

      // @hiaaryan: Left where a hand scrolled it to, until that is let go of.
      if (!loose) place(centred(box, anchor));
      // @hiaaryan: The markers stand off the playing row by its real height, and History
      // off the album it opens, which stays on it.
      const head = anchor.previousElementSibling;
      const album = head instanceof HTMLElement && "album" in head.dataset;
      box.style.setProperty("--half", `${anchor.clientHeight / 2}px`);
      box.style.setProperty(
        "--head",
        `${album ? anchor.offsetTop - head.offsetTop : 0}px`,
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
  }, [open, index, paths, loose, place, forget]);

  const albums = useMemo(() => albumsIn(paths), [paths]);

  // @hiaaryan: A key that stays with each row and header as the queue is rearranged, so
  // its cover is never loaded again: the path, and which time it has come up.
  const keys = useMemo(() => {
    const seen = new Map<string, number>();
    const key = (of: string) => {
      seen.set(of, (seen.get(of) ?? 0) + 1);
      return `${of}\u0000${seen.get(of)}`;
    };

    return paths.map((path, at) => {
      const album = albums[at];
      const head = album?.place === 0 ? key(`\u0000${album.name}`) : undefined;

      return { row: key(path), head };
    });
  }, [paths, albums]);

  // @hiaaryan: Where a block of rows begins and ends in the list, from its header if it
  // is taken with one.
  const edges = (at: number, head: boolean, count = 1) => {
    const [first, last] = [rows.current[at], rows.current[at + count - 1]];
    const top = head ? first?.previousElementSibling : first;

    return {
      top: top instanceof HTMLElement ? top.offsetTop : 0,
      bottom: last ? last.offsetTop + last.clientHeight : 0,
    };
  };

  // @hiaaryan: The row or album header an event fell on, and the rows taken with it: its
  // own, or all of its album's if `whole` or by the header.
  const block = (target: Element | null, whole: boolean) => {
    const row = target?.closest<HTMLElement>("[data-at]");
    if (!row) return null;

    const at = Number(row.dataset.at);
    const album = whole || "album" in row.dataset ? albums[at] : undefined;
    const [from, count] = album ? [at - album.place, album.size] : [at, 1];
    const gap = list.current ? getComputedStyle(list.current).rowGap : "0";
    const { top, bottom } = edges(from, !!album, count);
    const span = bottom - top + parseFloat(gap);

    return { at, from, count, head: !!album, top, bottom, span };
  };

  // @hiaaryan: Lets the rows finish moving, then says the queue to the player as it now
  // stands. Nothing slides after: each row is already where it was dragged or drawn up to.
  const land = (lift: Lift) => {
    setLift({ ...lift, drop: true });

    landing.current = window.setTimeout(() => {
      const next = [...paths];
      const taken = next.splice(lift.from, lift.count);
      if (!lift.gone) next.splice(lift.to, 0, ...taken);

      queueKey.current = next.join("\u0000");
      setAnimated(false);
      setLift(null);
      setPaths(next);
      if (scrolling) release();
      void follow(next, index, lift.gone ? taken : []);
      // @hiaaryan: A little after, so no row is caught short of where it was going.
    }, DROP_MS + 50);
  };

  // @hiaaryan: A remove button was pressed, by the mouse or the keyboard: its rows fade
  // while the ones after them close up, and then they are out of the queue.
  const onClick = (event: React.MouseEvent) => {
    const button = (event.target as Element).closest("[data-remove]");
    const found = block(button, false);
    if (!found || lift || found.from <= index) return;

    const { from, count, head, span } = found;
    container.current?.style.setProperty("--dy", "0px");
    hold();
    land({ from, count, head, to: paths.length - count, span, gone: true });
  };

  // @hiaaryan: An album is pressed as one, wherever on it: its tracks keep their order.
  const onPointerDown = (event: React.PointerEvent) => {
    const found = block(event.target as Element, true);
    const button = (event.target as Element).closest("button");
    if (!found || button || lift || event.button !== 0) return;

    press.current = {
      ...found,
      y: event.clientY,
      moved: false,
      // @hiaaryan: For each place, the middle of the song or the whole album it is in.
      mids: paths.map((_, at) => {
        const album = albums[at];
        const start = at - (album?.place ?? 0);
        const { top, bottom } = edges(start, !!album, album?.size);

        return (top + bottom) / 2;
      }),
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const onPointerMove = (event: React.PointerEvent) => {
    const held = press.current;
    if (!held) return;
    // @hiaaryan: Let go of where no `pointerup` came, as under a menu: hovering is no drag.
    if (!event.buttons) return onPointerCancel();

    const dy = event.clientY - held.y;
    held.moved ||= Math.abs(dy) > SLOP;
    // @hiaaryan: Only what is still to come is moved, and by a mouse: a finger scrolls.
    const fixed = held.from <= index || event.pointerType !== "mouse";
    if (!held.moved || fixed || lift?.drop) return;

    // @hiaaryan: Past each song or album whose middle the block's leading edge crossed,
    // and never into an album, nor above what is left of the one playing.
    let to = held.from;
    const [count, mids] = [held.count, held.mids];
    while (to + count < paths.length && held.bottom + dy > mids[to + count]) {
      to += albums[to + count]?.size ?? 1;
    }
    // @hiaaryan: Only while it has not gone down: past there `to - 1` is the block itself.
    while (to > index + 1 && to <= held.from) {
      const size = albums[to - 1]?.size ?? 1;
      if (to - size <= index || held.top + dy >= mids[to - 1]) break;
      to -= size;
    }

    container.current?.style.setProperty("--dy", `${dy}px`);
    if (!lift) hold();
    if (to !== lift?.to) {
      setLift({ from: held.from, count, head: held.head, to, span: held.span });
    }
  };

  const onPointerUp = () => {
    const held = press.current;
    press.current = null;
    if (!held || lift?.drop) return;

    if (!lift) {
      if (held.moved || held.at === index) return;

      // @hiaaryan: Shown at once and from wherever it was scrolled to, so every row glides
      // there. Read again after: the same file twice in a queue changes no path.
      const read = () => setAdded((count) => count + 1);
      if (scrolling) back();
      setIndex(held.at);
      return void commands.jump(held.at).then(read);
    }

    // @hiaaryan: Onto the place it has been given, from wherever it was let go of.
    const { from, to, count } = lift;
    const rest =
      to > from
        ? edges(to + count - 1, false).bottom - held.bottom
        : to < from
          ? edges(to, !!albums[to]).top - held.top
          : 0;
    container.current?.style.setProperty("--dy", `${rest}px`);
    land(lift);
  };

  // @hiaaryan: The press was taken away, so nothing was clicked and nothing is moved.
  const onPointerCancel = () => {
    press.current = null;
    if (lift && !lift.drop) setLift(null);
    if (scrolling) release();
  };

  // @hiaaryan: Where a row rides: on the shared offset, pushed clear of the playing row,
  // which stays on it. As margin it would jerk two rows per change.
  const ride = (position: number, header = false): React.CSSProperties => {
    // @hiaaryan: The header a lifted first track leaves behind moves as the row before it.
    const left = header && lift && !lift.head && position === lift.from;
    const at = left ? position - 0.5 : position;
    const held = !!lift && at >= lift.from && at < lift.from + lift.count;
    // @hiaaryan: The rows a lifted block has passed give it their room, and take its own.
    const room =
      !lift || held
        ? 0
        : at >= lift.from + lift.count && at < lift.to + lift.count
          ? -lift.span
          : at >= lift.to && at < lift.from
            ? lift.span
            : 0;
    const side = Math.sign(position - index) * ACTIVE_SPACING + room;
    // @hiaaryan: As a lyric line: no glide under a hand, and each in its turn back from it.
    const glide = animated && !loose;
    const delay = lift || !glide ? "0ms" : wait(Math.abs(index - position));
    const taken = held && !lift?.drop ? 0 : DROP_MS;
    const eased = lift ? `${taken}ms var(--ease-out)` : glide ? SLIDE : "0ms";
    const y = `calc(var(--y, 0px) + ${side}px + ${held ? "var(--dy)" : "0px"})`;

    return {
      transform: `translateY(${y}) translateZ(0)`,
      willChange: glide ? "transform" : "auto",
      opacity: held && lift?.gone ? 0 : undefined,
      zIndex: held ? 1 : undefined,
      transition: [
        `transform ${animated ? eased : "0ms"} ${delay}`,
        `opacity ${lift ? DROP_MS : 0}ms`,
      ].join(),
    };
  };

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
      {...(lift ? null : handlers)}
    >
      <div
        ref={list}
        // @hiaaryan: Hears the remove buttons inside it, and is nothing to a screen reader.
        role="presentation"
        className="flex w-full flex-col gap-2 select-none"
        onClick={onClick}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
      >
        {paths.flatMap((path, position) => {
          const album = albums[position];

          // @hiaaryan: A header rides with its first track, and stays on it while that plays.
          return [
            album?.place === 0 ? (
              <div
                key={keys[position].head}
                data-album
                data-at={position}
                style={ride(position, true)}
                className={position === index ? undefined : "cursor-pointer"}
              >
                <Album
                  name={album.name}
                  size={album.size}
                  covers={album.covers}
                  song={songs.get(path)}
                  active={index >= position && index < position + album.size}
                  removable={position > index}
                />
              </div>
            ) : null,
            <div
              key={keys[position].row}
              ref={(element) => {
                rows.current[position] = element;
              }}
              data-at={position}
              style={ride(position)}
              className={position === index ? undefined : "cursor-pointer"}
            >
              <Row
                path={path}
                song={songs.get(path)}
                active={position === index}
                branch={album && (album.place < album.size - 1 ? "on" : "end")}
                // @hiaaryan: Faded toward a marker, and toward the cover its album opens with.
                cutAbove={
                  !!album &&
                  (!album.place || position === index || position === index + 1)
                }
                cutBelow={position === index || position === index - 1}
                removable={position > index}
              />
            </div>,
          ];
        })}
      </div>

      {/* @hiaaryan: Only before anything has played: with a track on, no rows is not read yet. */}
      {currentPath || paths.length ? null : (
        <Notice>Your queue is empty. Play a song to fill it.</Notice>
      )}

      {index > 0 ? (
        <Marker
          label="History"
          icon={ArrowUp01Icon}
          hidden={shifting || scrolling}
          style={{
            bottom: `calc(50% + var(--half) + var(--head) + ${LABEL_CLEAR}px)`,
          }}
        />
      ) : null}

      {index < paths.length - 1 ? (
        <Marker
          label="Up Next"
          icon={ArrowDown01Icon}
          hidden={shifting || scrolling}
          style={{ top: `calc(50% + var(--half) + ${LABEL_CLEAR}px)` }}
        />
      ) : null}
    </div>
  );
});
