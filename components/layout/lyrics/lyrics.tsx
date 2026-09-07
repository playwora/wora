"use client";

import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { ScrollArea } from "@/components/ui/scroll-area";
import { cn } from "@/lib/utils";

import type { LineProps, LyricProps, ViewProps } from "./types";

const LEAD_MS = 1000;

/** Shortest intro worth a placeholder; below this it would only flash. */
const INTRO_MIN_MS = 1500;

function parseLRC(lrc: string): LyricProps[] {
  const lines = lrc.trim().split(/\r?\n/);
  const parsed: LyricProps[] = [];

  const lrcRegex = /^\[(\d{2}):(\d{2})\.(\d{2,3})\]\s*(.*)$/;
  const bracketRegex = /[[(](.*?)[)\]]/;

  for (let index = 0; index < lines.length; index++) {
    const trimmed = lines[index].trim();
    if (!trimmed) continue;

    const match = trimmed.match(lrcRegex);
    if (!match) continue;

    const minutes = Number(match[1]);
    const seconds = Number(match[2]);
    const fraction = Number(match[3]);
    const fractionIsMs = match[3].length === 3;

    let textRaw = match[4].trim();
    let bracket: string | undefined;
    let position: "above" | "below" | undefined;

    const bracketMatch = bracketRegex.exec(textRaw);
    if (bracketMatch) {
      const bracketChunk = bracketMatch[0];
      const bracketInner = bracketMatch[1].trim();
      const bracketIndex = bracketMatch.index ?? -1;

      if (bracketIndex === 0) {
        const afterBracketPos = bracketChunk.length;
        const hasCommaSpace =
          textRaw.slice(afterBracketPos, afterBracketPos + 2) === ", ";
        textRaw = textRaw
          .slice(afterBracketPos + (hasCommaSpace ? 2 : 0))
          .trim();
        bracket = bracketInner;
        position = "above";
      } else {
        const before = textRaw.slice(0, bracketIndex);
        const after = textRaw.slice(bracketIndex + bracketChunk.length);
        textRaw = (before + after).trim();
        bracket = bracketInner;
        position = "below";
      }
    }

    const fractionMs = fractionIsMs ? fraction : fraction * 10;
    const startInMs = (minutes * 60 + seconds) * 1000 + fractionMs;

    const start = Math.max(0, startInMs - LEAD_MS);

    // Bracket was the whole line, so promote it instead of captioning an empty "...".
    const sectionLabel = textRaw === "" ? bracket : undefined;

    parsed.push({
      id: String(index),
      text: sectionLabel ?? (textRaw || "..."),
      bracket: sectionLabel === undefined ? bracket : undefined,
      start,
      position: sectionLabel === undefined ? position : undefined,
      section: sectionLabel !== undefined,
    });
  }

  // Without a line at zero `activeLineIndex` stays -1 through the whole intro.
  const [first] = parsed;
  if (first && first.start >= INTRO_MIN_MS) {
    parsed.unshift({ id: "intro", text: "...", start: 0 });
  }

  return parsed;
}

/** Plain lyrics carry no timing, so a line is only its text and its order. */
function parsePlain(text: string): LyricProps[] {
  return text
    .trim()
    .split(/\r?\n/)
    .map((line, index) => {
      const trimmed = line.trim();
      // "[Verse 1]" and "(Chorus)" mark a section rather than being sung.
      const section = /^[[(].*[)\]]$/.test(trimmed);

      return {
        id: String(index),
        text: section ? trimmed.slice(1, -1).trim() : trimmed,
        start: 0,
        section,
      };
    })
    .filter((line) => line.text !== "");
}

/**
 * Unsynced lyrics: the same type as the synced view, but nothing is "active", so
 * there is no dimming, no blur and no follow — the list simply scrolls.
 */
export function PlainView({ lyrics }: { lyrics: string }) {
  const lines = useMemo(() => parsePlain(lyrics), [lyrics]);

  return (
    <div className="relative flex h-full w-full items-center justify-center overflow-hidden">
      <ScrollArea
        className="h-full w-full max-w-4xl"
        viewportClassName="flex flex-col items-center px-6 py-0"
        scrollbar={false}
      >
        {/* Half the container, so the first line opens at the middle. `py-[50vh]`
            like the synced view would sit low: the panel is `100vh - 110px`. */}
        <div className="h-1/2 w-full shrink-0" aria-hidden />

        <div className="flex w-full animate-in flex-col gap-10 duration-500 fade-in-0">
          {lines.map((line) => (
            <p
              key={line.id}
              className={cn(
                "w-full origin-left text-left text-2xl font-semibold tracking-tight text-foreground/30 first-letter:uppercase",
                line.section && "text-base font-normal text-foreground/50",
              )}
            >
              {line.text}
            </p>
          ))}
        </div>

        <div className="h-1/2 w-full shrink-0" aria-hidden />
      </ScrollArea>
    </div>
  );
}

const Line = React.memo<LineProps>(
  ({
    lyric,
    index,
    isActive,
    effectiveActiveIndex,
    shouldAnimateTransform,
    yOffset,
    lyricRef,
    onSeek,
    isUserScrolling,
  }) => {
    const distance = Math.abs(effectiveActiveIndex - index);

    const lineStyle: React.CSSProperties = useMemo(
      () => ({
        transform: `translateY(${yOffset}px) translateZ(0)`,
        transitionProperty: "transform",
        transitionDuration: shouldAnimateTransform ? "1200ms" : "0ms",
        transitionDelay: shouldAnimateTransform ? `${distance * 60}ms` : "0ms",
        transitionTimingFunction: "cubic-bezier(0.25, 0.4, 0.25, 1)",
        willChange: shouldAnimateTransform ? "transform" : "auto",
      }),
      [distance, yOffset, shouldAnimateTransform],
    );

    const textStyle: React.CSSProperties = useMemo(
      () => ({
        opacity: isActive ? 1 : 0.4,
        transform: `scale(${isActive ? 1 : 0.95}) translateZ(0)`,
        filter: isUserScrolling
          ? "blur(0px)"
          : isActive
            ? "blur(0px)"
            : "blur(2px)",
        transitionProperty: "opacity, transform, filter, color",
        transitionDuration: "800ms",
        transitionTimingFunction: "cubic-bezier(0.25, 0.1, 0.25, 1)",
        willChange: isActive ? "opacity, transform" : "auto",
      }),
      [isActive, isUserScrolling],
    );

    const bracketStyle: React.CSSProperties = useMemo(
      () => ({
        opacity: isActive
          ? lyric.position === "above"
            ? 0.8
            : 0.7
          : lyric.position === "above"
            ? 0.4
            : 0.3,
        transitionProperty: "opacity",
        transitionDuration: "500ms",
        transitionTimingFunction: "cubic-bezier(0.25, 0.1, 0.25, 1)",
      }),
      [isActive, lyric.position],
    );

    const handleSeek = useCallback(() => {
      if (onSeek) {
        onSeek(lyric.start / 1000);
      }
    }, [onSeek, lyric.start]);

    const handleKeyDown = useCallback(
      (e: React.KeyboardEvent) => {
        if (onSeek && (e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          handleSeek();
        }
      },
      [onSeek, handleSeek],
    );

    return (
      <div
        ref={lyricRef}
        className="lyric-line w-full origin-left text-left"
        style={lineStyle}
      >
        <button
          type="button"
          style={textStyle}
          onClick={handleSeek}
          onKeyDown={handleKeyDown}
          disabled={!onSeek}
          tabIndex={onSeek ? 0 : -1}
          aria-label={
            onSeek
              ? `Seek to ${Math.floor(lyric.start / 1000)} seconds`
              : undefined
          }
          className={cn(
            "lyric-text origin-left text-2xl font-semibold tracking-tight",
            isActive ? "active text-foreground" : "text-foreground/30",
            onSeek && "cursor-pointer hover:text-foreground/80",
            "w-full border-0 bg-transparent p-0 text-left",
            !onSeek && "cursor-default",
          )}
        >
          {lyric.bracket && lyric.position === "above" && (
            <div
              className="mb-1 text-base text-foreground/50 first-letter:uppercase"
              style={bracketStyle}
            >
              {lyric.bracket}
            </div>
          )}

          <div
            className={cn(
              "text-pretty first-letter:uppercase",
              // The bracket caption's size and weight, in the line's own slot.
              lyric.section && "text-base font-normal text-foreground/50",
            )}
            style={lyric.section ? bracketStyle : undefined}
          >
            {lyric.text}
          </div>

          {lyric.bracket && lyric.position !== "above" && (
            <div
              className="mt-1 text-base text-foreground/50 first-letter:uppercase"
              style={bracketStyle}
            >
              {lyric.bracket}
            </div>
          )}
        </button>
      </div>
    );
  },
);

Line.displayName = "Line";

export function View({ lyrics: lyricsInput, time, onSeek }: ViewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const lineRefs = useRef<(HTMLDivElement | null)[]>([]);

  const [isUserScrolling, setIsUserScrolling] = useState(false);
  const [isResetting, setIsResetting] = useState(false);
  const [yOffset, setYOffset] = useState(0);
  const yOffsetRef = useRef(0);
  // The first placement after the panel appears has to land without sliding, so
  // opening mid-song shows the active line already centred.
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

        window.setTimeout(() => {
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

    // Nothing is laid out while the panel is `display: none`, and a zero
    // measurement would pin the first line to the padding instead of the centre.
    // It also means the panel is hidden, so the next open starts fresh.
    if (containerHeight === 0) {
      setPlaced(false);
      return;
    }

    const baseOffset = containerHeight / 2 - lineHeight / 2 - lineTop;

    setYOffset(baseOffset);
    yOffsetRef.current = baseOffset;

    // Only after a real placement has been painted, never merely because the
    // effect ran — the passes above bail out before the lines exist.
    cancelAnimationFrame(placeFrame.current);
    placeFrame.current = requestAnimationFrame(() => setPlaced(true));
  }, [activeLineIndex, lyrics.length, isUserScrolling, isResetting]);

  useEffect(() => () => cancelAnimationFrame(placeFrame.current), []);

  useLayoutEffect(recenter, [recenter]);

  // The index changing was the only thing that re-measured, so a panel opened
  // after mount, or a webfont swapping in, left the first line stale until the
  // next lyric. Geometry changes have to re-measure too.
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
