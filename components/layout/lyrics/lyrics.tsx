"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { Line } from "./line";
import { parseLRC } from "./parse";
import type { ViewProps } from "./types";

export function View({ lyrics: lyricsInput, time, onSeek }: ViewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const lineRefs = useRef<(HTMLDivElement | null)[]>([]);

  const [isUserScrolling, setIsUserScrolling] = useState(false);
  const [isResetting, setIsResetting] = useState(false);
  const [yOffset, setYOffset] = useState(0);
  const yOffsetRef = useRef(0);
  // @hiaaryan: The first placement after the panel appears must not slide, so mid-song opens centred.
  const [placed, setPlaced] = useState(false);
  const placeFrame = useRef(0);

  const userScrollTimeoutRef = useRef<number | null>(null);
  const touchStartRef = useRef(0);

  const lyrics = useMemo(() => parseLRC(lyricsInput), [lyricsInput]);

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

  const scheduleReset = useCallback(
    (_label: "wheel" | "touch") => {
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
    },
    [clearUserScrollTimeout],
  );

  const recenter = useCallback(() => {
    if (isUserScrolling && !isResetting) return;

    const container = containerRef.current;
    if (!container || !lyrics.length) return;

    const baseIndex = activeLineIndex === -1 ? 0 : activeLineIndex;
    const baseLine = lineRefs.current[baseIndex];
    if (!baseLine) return;

    const containerHeight = container.clientHeight;
    const lineHeight = baseLine.clientHeight;
    const lineTop = baseLine.offsetTop;

    // @hiaaryan: A zero measurement means the panel is hidden, so bail and let the next open start fresh.
    if (containerHeight === 0) {
      setPlaced(false);
      return;
    }

    const baseOffset = containerHeight / 2 - lineHeight / 2 - lineTop;

    setYOffset(baseOffset);
    yOffsetRef.current = baseOffset;

    // @hiaaryan: Only after a real placement painted; the passes above bail before the lines exist.
    cancelAnimationFrame(placeFrame.current);
    placeFrame.current = requestAnimationFrame(() => setPlaced(true));
  }, [activeLineIndex, lyrics.length, isUserScrolling, isResetting]);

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

  const getScrollBounds = useCallback(() => {
    const container = containerRef.current;
    if (!container || !lyrics.length) return null;

    const firstLine = lineRefs.current[0];
    const lastLine = lineRefs.current[lyrics.length - 1];
    if (!firstLine || !lastLine) return null;

    const containerHeight = container.clientHeight;

    const firstOffset =
      containerHeight / 2 - firstLine.clientHeight / 2 - firstLine.offsetTop;

    const lastOffset =
      containerHeight / 2 - lastLine.clientHeight / 2 - lastLine.offsetTop;

    const minOffset = Math.min(firstOffset, lastOffset);
    const maxOffset = Math.max(firstOffset, lastOffset);

    return { minOffset, maxOffset };
  }, [lyrics.length]);

  const handleWheel = useCallback(
    (e: React.WheelEvent<HTMLDivElement>) => {
      e.preventDefault();

      if (!lyrics.length) return;

      if (isResetting) {
        setIsResetting(false);
        clearUserScrollTimeout();
      }

      if (!isUserScrolling) {
        setIsUserScrolling(true);
      }

      let nextOffset = yOffsetRef.current - e.deltaY;

      const bounds = getScrollBounds();
      if (bounds) {
        const { minOffset, maxOffset } = bounds;
        nextOffset = Math.max(minOffset, Math.min(maxOffset, nextOffset));
      }

      yOffsetRef.current = nextOffset;
      setYOffset(nextOffset);
      scheduleReset("wheel");
    },
    [
      isUserScrolling,
      isResetting,
      clearUserScrollTimeout,
      scheduleReset,
      getScrollBounds,
      lyrics.length,
    ],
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
      e.preventDefault();

      if (!lyrics.length) return;

      const currentY = e.touches[0]?.clientY ?? 0;
      const delta = currentY - touchStartRef.current;
      touchStartRef.current = currentY;

      if (isResetting) {
        setIsResetting(false);
        clearUserScrollTimeout();
      }

      if (!isUserScrolling) {
        setIsUserScrolling(true);
      }

      let nextOffset = yOffsetRef.current + delta;

      const bounds = getScrollBounds();
      if (bounds) {
        const { minOffset, maxOffset } = bounds;
        nextOffset = Math.max(minOffset, Math.min(maxOffset, nextOffset));
      }

      yOffsetRef.current = nextOffset;
      setYOffset(nextOffset);
      scheduleReset("touch");
    },
    [
      isUserScrolling,
      isResetting,
      clearUserScrollTimeout,
      scheduleReset,
      getScrollBounds,
      lyrics.length,
    ],
  );

  useEffect(() => {
    return () => {
      clearUserScrollTimeout();
    };
  }, [clearUserScrollTimeout]);

  const effectiveActiveIndex = activeLineIndex === -1 ? 0 : activeLineIndex;
  const shouldAnimateTransform = placed && (!isUserScrolling || isResetting);

  return (
    <div className="relative flex h-full w-full items-center justify-center overflow-hidden">
      <div
        ref={containerRef}
        className="relative flex h-full w-full max-w-4xl flex-col items-center overflow-hidden px-6"
        onWheel={handleWheel}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
      >
        <div
          ref={contentRef}
          className="lyrics-container flex w-full animate-in flex-col gap-10 py-[50vh] duration-500 fade-in-0"
        >
          {lyrics.map((lyric, index) => (
            <Line
              key={lyric.id}
              lyric={lyric}
              index={index}
              isActive={index === activeLineIndex}
              effectiveActiveIndex={effectiveActiveIndex}
              shouldAnimateTransform={shouldAnimateTransform}
              yOffset={yOffset}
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
}
