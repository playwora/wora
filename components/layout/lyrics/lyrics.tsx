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
import { centred, useFreeScroll } from "@/lib/free-scroll";
import { FADE_IN } from "@/lib/motion";

import { Line } from "./line";
import type { ViewProps } from "./types";

// @hiaaryan: Memoised: the player re-renders every second, and each pass rebuilt every line.
export const View = memo(function View({ lyrics, onSeek, big }: ViewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const lineRefs = useRef<(HTMLDivElement | null)[]>([]);

  // @hiaaryan: The first placement after the panel appears must not slide, so mid-song opens centred.
  const [placed, setPlaced] = useState(false);
  const placeFrame = useRef(0);

  const ends = useCallback(() => {
    const container = containerRef.current;
    const first = lineRefs.current[0];
    const last = lineRefs.current[lyrics.length - 1];
    if (!container || !first || !last) return null;

    return [first, last].map((line) => centred(container, line));
  }, [lyrics.length]);

  const {
    scrolling: isUserScrolling,
    resetting: isResetting,
    place,
    forget,
    handlers,
  } = useFreeScroll(containerRef, contentRef, ends);

  // @hiaaryan: Every moment the view has to re-render: a line taking over.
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

  const recenter = useCallback(() => {
    forget();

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
  }, [
    activeLineIndex,
    lyrics.length,
    isUserScrolling,
    isResetting,
    place,
    forget,
  ]);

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
        {...handlers}
      >
        <div
          ref={contentRef}
          className={`${FADE_IN} flex w-full flex-col gap-10 py-[50vh] group-data-big/lyrics:gap-14`}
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
