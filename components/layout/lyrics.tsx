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

export interface Line {
  id: string;
  text: string;
  bracketText?: string;
  start: number;
  position?: "above" | "below";
}

interface LyricsViewProps {
  lyrics: string;
  currentTime: number;
  onSeek?: (timeInSeconds: number) => void;
}

const LEAD_MS = 1000;

function parseLRC(lrcString: string): Line[] {
  const lines = lrcString.trim().split(/\r?\n/);
  const parsed: Line[] = [];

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
    let bracketText: string | undefined;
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
        bracketText = bracketInner;
        position = "above";
      } else {
        const before = textRaw.slice(0, bracketIndex);
        const after = textRaw.slice(bracketIndex + bracketChunk.length);
        textRaw = (before + after).trim();
        bracketText = bracketInner;
        position = "below";
      }
    }

    const fractionMs = fractionIsMs ? fraction : fraction * 10;
    const startInMs = (minutes * 60 + seconds) * 1000 + fractionMs;

    const start = Math.max(0, startInMs - LEAD_MS);

    parsed.push({
      id: String(index),
      text: textRaw || "...",
      bracketText,
      start,
      position,
    });
  }

  return parsed;
}

type CSSVarStyle = React.CSSProperties;

interface LyricLineProps {
  line: Line;
  index: number;
  isActive: boolean;
  effectiveActiveIndex: number;
  shouldAnimateTransform: boolean;
  yOffset: number;
  lineRef: (el: HTMLDivElement | null) => void;
  onSeek?: (timeInSeconds: number) => void;
  isUserScrolling: boolean;
}

const LyricLine = React.memo<LyricLineProps>(
  ({
    line,
    index,
    isActive,
    effectiveActiveIndex,
    shouldAnimateTransform,
    yOffset,
    lineRef,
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
          ? line.position === "above"
            ? 0.8
            : 0.7
          : line.position === "above"
            ? 0.4
            : 0.3,
        transitionProperty: "opacity",
        transitionDuration: "500ms",
        transitionTimingFunction: "cubic-bezier(0.25, 0.1, 0.25, 1)",
      }),
      [isActive, line.position],
    );

    const handleSeek = useCallback(() => {
      if (onSeek) {
        onSeek(line.start / 1000);
      }
    }, [onSeek, line.start]);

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
        ref={lineRef}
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
              ? `Seek to ${Math.floor(line.start / 1000)} seconds`
              : undefined
          }
          className={cn(
            "lyric-text origin-left font-semibold text-2xl tracking-tight",
            isActive ? "active text-white" : "text-white/30",
            onSeek && "cursor-pointer hover:text-white/80",
            "w-full border-0 bg-transparent p-0 text-left",
            !onSeek && "cursor-default",
          )}
        >
          {line.bracketText && line.position === "above" && (
            <div
              className="mb-2 text-base text-white/50 first-letter:uppercase"
              style={bracketStyle}
            >
              {line.bracketText}
            </div>
          )}

          <div className="text-pretty first-letter:uppercase">{line.text}</div>

          {line.bracketText && line.position !== "above" && (
            <div
              className="mt-2 text-base text-white/50 first-letter:uppercase"
              style={bracketStyle}
            >
              {line.bracketText}
            </div>
          )}
        </button>
      </div>
    );
  },
);

LyricLine.displayName = "LyricLine";

export function LyricsView({
  lyrics: lyricsInput,
  currentTime,
  onSeek,
}: LyricsViewProps) {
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
    if (currentTime < lyrics[0].start) return -1;

    for (let i = 0; i < lyrics.length; i++) {
      const line = lyrics[i];
      const next = lyrics[i + 1];
      if (currentTime >= line.start && (!next || currentTime < next.start)) {
        return i;
      }
    }

    return lyrics.length - 1;
  }, [lyrics, currentTime]);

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

  // compute scroll boundaries based on first & last line centered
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
        <div className="lyrics-container flex w-full flex-col gap-10 py-[50vh]">
          {lyrics.map((line, index) => (
            <LyricLine
              key={line.id}
              line={line}
              index={index}
              isActive={index === activeLineIndex}
              effectiveActiveIndex={effectiveActiveIndex}
              shouldAnimateTransform={shouldAnimateTransform}
              yOffset={yOffset}
              lineRef={(el) => {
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
