"use client";

import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { cn } from "@/lib/utils";

import type { CSSVarStyle, LineProps, LyricProps, ViewProps } from "./types";

const LEAD_MS = 1000;

/**
 * Shortest intro worth marking with a placeholder.
 *
 * Below this the first line is effectively already singing, and a placeholder
 * would only flash on screen.
 */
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

    // When the bracket was the whole line there is nothing left to sing, so
    // promote it into the line itself instead of captioning an empty "...".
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

  // Synced files usually begin well into the track. Without a line anchored at
  // zero `activeLineIndex` stays -1 through the whole intro and nothing is
  // highlighted, so stand in with the same "..." the parser already uses for
  // empty timed lines.
  const [first] = parsed;
  if (first && first.start >= INTRO_MIN_MS) {
    parsed.unshift({ id: "intro", text: "...", start: 0 });
  }

  return parsed;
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

    const lineStyle: CSSVarStyle = useMemo(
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
              // Matches the bracket caption's size and weight, just centred in
              // the line's own slot rather than sitting above it.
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
  const lineRefs = useRef<(HTMLDivElement | null)[]>([]);

  const [isUserScrolling, setIsUserScrolling] = useState(false);
  const [isResetting, setIsResetting] = useState(false);
  const [yOffset, setYOffset] = useState(0);
  const yOffsetRef = useRef(0);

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

  useLayoutEffect(() => {
    if (isUserScrolling && !isResetting) return;

    const container = containerRef.current;
    if (!container || !lyrics.length) return;

    const baseIndex = activeLineIndex === -1 ? 0 : activeLineIndex;
    const baseLine = lineRefs.current[baseIndex];
    if (!baseLine) return;

    const containerHeight = container.clientHeight;
    const lineHeight = baseLine.clientHeight;
    const lineTop = baseLine.offsetTop;

    const baseOffset = containerHeight / 2 - lineHeight / 2 - lineTop;

    setYOffset(baseOffset);
    yOffsetRef.current = baseOffset;
  }, [activeLineIndex, lyrics.length, isUserScrolling, isResetting]);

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
  const shouldAnimateTransform = !isUserScrolling || isResetting;

  return (
    <div className="relative flex h-full w-full items-center justify-center overflow-hidden">
      <div
        ref={containerRef}
        className="relative flex h-full w-full max-w-4xl flex-col items-center overflow-hidden px-6"
        onWheel={handleWheel}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
      >
        <div className="lyrics-container flex w-full animate-in flex-col gap-10 py-[50vh] duration-1000 fade-in-0">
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
