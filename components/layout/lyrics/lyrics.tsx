"use client";

import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { useClock } from "@/lib/clock";

import { Line } from "./line";
import { parseLRC, parseTimed } from "./parse";
import type { ViewProps } from "./types";

// @hiaaryan: The offset that puts `line` in the middle of `container`.
const centred = (container: HTMLElement, line: HTMLElement) =>
  container.clientHeight / 2 - line.clientHeight / 2 - line.offsetTop;

// @hiaaryan: Memoised because the player above re-renders every second for the seek bar, and
// each pass through here rebuilt every line — a hitch once a second, in the middle of a word.
export const View = memo(function View({
  lyrics: lyricsInput,
  lines,
  onSeek,
  big,
}: ViewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const lineRefs = useRef<(HTMLDivElement | null)[]>([]);

  const [isUserScrolling, setIsUserScrolling] = useState(false);
  const [isResetting, setIsResetting] = useState(false);
  // @hiaaryan: The one offset every line is moved by. It lives on the container as `--y` and
  // never in state: a scroll changes it on every wheel event, and re-rendering every line
  // for each of those is what dropped frames.
  const yOffset = useRef(0);
  // @hiaaryan: How far a scroll may go, measured once per layout rather than per event:
  // reading layout straight after writing a style makes the browser redo its styles there.
  const bounds = useRef<number[] | null>(null);
  // @hiaaryan: The first placement after the panel appears must not slide, so mid-song opens centred.
  const [placed, setPlaced] = useState(false);
  const placeFrame = useRef(0);

  const userScrollTimeoutRef = useRef<number | null>(null);
  const touchStartRef = useRef(0);

  const lyrics = useMemo(
    () => (lines ? parseTimed(lines) : parseLRC(lyricsInput)),
    [lines, lyricsInput],
  );

  // @hiaaryan: Every moment the view has to re-render: a line taking over. Between two of
  // these nothing React owns changes.
  const boundaries = useMemo(
    () => [...new Set(lyrics.map((line) => line.start))].sort((a, b) => a - b),
    [lyrics],
  );

  const time = useClock(boundaries);

  const activeLineIndex = useMemo(() => {
    if (!lyrics.length) return -1;
    if (time < lyrics[0].start) return -1;

    for (let i = 0; i < lyrics.length; i++) {
      const line = lyrics[i];
      const next = lyrics[i + 1];
      if (time >= line.start && (!next || time < next.start)) {
        return i;
      }
    }

    return lyrics.length - 1;
  }, [lyrics, time]);

  const clearUserScrollTimeout = useCallback(() => {
    if (userScrollTimeoutRef.current !== null) {
      window.clearTimeout(userScrollTimeoutRef.current);
      userScrollTimeoutRef.current = null;
    }
  }, []);

  const place = useCallback((offset: number) => {
    yOffset.current = offset;
    containerRef.current?.style.setProperty("--y", `${offset}px`);
  }, []);

  const scheduleReset = useCallback(() => {
    clearUserScrollTimeout();

    userScrollTimeoutRef.current = window.setTimeout(() => {
      setIsResetting(true);

      // @hiaaryan: Into the same ref, since the outer one has fired: unmounting between
      // these two leaves an untracked timer that wakes up to set state on a dead view.
      userScrollTimeoutRef.current = window.setTimeout(() => {
        setIsUserScrolling(false);
        setIsResetting(false);
      }, 1200);
    }, 3000);
  }, [clearUserScrollTimeout]);

  const recenter = useCallback(() => {
    bounds.current = null;

    if (isUserScrolling && !isResetting) return;

    const container = containerRef.current;
    if (!container || !lyrics.length) return;

    const baseIndex = activeLineIndex === -1 ? 0 : activeLineIndex;
    const baseLine = lineRefs.current[baseIndex];
    if (!baseLine) return;

    // @hiaaryan: A zero measurement means the panel is hidden, so bail and let the next open start fresh.
    if (container.clientHeight === 0) {
      setPlaced(false);
      return;
    }

    place(centred(container, baseLine));

    // @hiaaryan: Only after a real placement painted; the passes above bail before the lines exist.
    cancelAnimationFrame(placeFrame.current);
    placeFrame.current = requestAnimationFrame(() => setPlaced(true));
  }, [activeLineIndex, lyrics.length, isUserScrolling, isResetting, place]);

  useEffect(() => () => cancelAnimationFrame(placeFrame.current), []);

  useLayoutEffect(recenter, [recenter]);

  // @hiaaryan: Index changes were the only re-measure, so an opened panel or a font swap left it stale.
  useEffect(() => {
    const container = containerRef.current;
    const content = contentRef.current;
    if (!container || !content) return;

    const observer = new ResizeObserver(recenter);
    observer.observe(container);
    observer.observe(content);

    return () => observer.disconnect();
  }, [recenter]);

  // @hiaaryan: A wheel or a finger, the same way: take the list over, move it, and hand it
  // back once it has been left alone. No state changes after the first event of a scroll.
  const scrollBy = useCallback(
    (delta: number) => {
      const container = containerRef.current;
      const first = lineRefs.current[0];
      const last = lineRefs.current[lyrics.length - 1];
      if (!container || !first || !last) return;

      setIsUserScrolling(true);
      setIsResetting(false);

      bounds.current ??= [first, last]
        .map((line) => centred(container, line))
        .sort((a, b) => a - b);
      const [min, max] = bounds.current;

      place(Math.max(min, Math.min(max, yOffset.current + delta)));
      scheduleReset();
    },
    [lyrics.length, place, scheduleReset],
  );

  const handleTouchStart = useCallback(
    (e: React.TouchEvent<HTMLDivElement>) => {
      touchStartRef.current = e.touches[0]?.clientY ?? 0;
      setIsResetting(false);
      clearUserScrollTimeout();
    },
    [clearUserScrollTimeout],
  );

  const handleTouchMove = useCallback(
    (e: React.TouchEvent<HTMLDivElement>) => {
      const currentY = e.touches[0]?.clientY ?? 0;
      scrollBy(currentY - touchStartRef.current);
      touchStartRef.current = currentY;
    },
    [scrollBy],
  );

  useEffect(() => {
    return () => {
      clearUserScrollTimeout();
    };
  }, [clearUserScrollTimeout]);

  const effectiveActiveIndex = activeLineIndex === -1 ? 0 : activeLineIndex;
  const shouldAnimateTransform = placed && (!isUserScrolling || isResetting);

  return (
    <div
      data-big={big || undefined}
      className="group/lyrics relative flex h-full w-full items-center justify-center overflow-hidden"
    >
      <div
        ref={containerRef}
        className="relative flex h-full w-full max-w-4xl flex-col items-center overflow-hidden px-6 group-data-big/lyrics:max-w-none"
        onWheel={(e) => scrollBy(-e.deltaY)}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
      >
        <div
          ref={contentRef}
          className="flex w-full animate-in flex-col gap-10 py-[50vh] duration-500 fade-in-0 group-data-big/lyrics:gap-14"
        >
          {lyrics.map((lyric, index) => (
            <Line
              key={lyric.id}
              lyric={lyric}
              index={index}
              isActive={index === activeLineIndex}
              effectiveActiveIndex={effectiveActiveIndex}
              shouldAnimateTransform={shouldAnimateTransform}
              lyricRef={(el: HTMLDivElement | null) => {
                lineRefs.current[index] = el;
              }}
              onSeek={onSeek}
              isUserScrolling={isUserScrolling}
            />
          ))}
        </div>
      </div>
    </div>
  );
});
