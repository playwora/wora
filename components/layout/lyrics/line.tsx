"use client";

import React, { useCallback, useMemo } from "react";

import { cn } from "@/lib/utils";

import type { LineProps } from "./types";
import { Words } from "./words";

// @hiaaryan: The full-screen sizes. Switched by `data-big` on the view, not by a prop: the
// line is memoised, and how large it is drawn is nothing it needs to re-render for. Sized
// off the window so a line fills the same share of the column on any display, with the
// captions at half of it throughout.
export const BIG_TEXT =
  "group-data-big/lyrics:text-[clamp(2.25rem,3vw,4.5rem)] group-data-big/lyrics:leading-tight";
export const CAPTION =
  "text-base text-foreground/50 first-letter:uppercase group-data-big/lyrics:text-[clamp(1.125rem,1.5vw,2.25rem)]";

// @hiaaryan: A line reads right to left when its first letter does. Decided from the lyric
// alone, so a Latin caption above an Arabic line does not turn the line around.
const RTL = /^[^\p{L}]*[\p{Script=Arabic}\p{Script=Hebrew}]/u;

export const Line = React.memo<LineProps>(
  ({
    lyric,
    index,
    isActive,
    effectiveActiveIndex,
    shouldAnimateTransform,
    lyricRef,
    onSeek,
    isUserScrolling,
  }) => {
    const distance = Math.abs(effectiveActiveIndex - index);

    const lineStyle: React.CSSProperties = useMemo(
      () => ({
        // @hiaaryan: `--y` is the list's shared offset, set on the container by the view.
        transform: "translateY(var(--y, 0px)) translateZ(0)",
        transitionProperty: "transform",
        transitionDuration: shouldAnimateTransform ? "1200ms" : "0ms",
        transitionDelay: shouldAnimateTransform ? `${distance * 60}ms` : "0ms",
        transitionTimingFunction: "cubic-bezier(0.25, 0.4, 0.25, 1)",
        willChange: shouldAnimateTransform ? "transform" : "auto",
      }),
      [distance, shouldAnimateTransform],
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
        // @hiaaryan: `--lyric-rest` is how dim the unsung words of the line are. It rides the
        // same 800ms as the rest, or the word mask would cut in on the frame the line lights.
        transitionProperty: "opacity, transform, filter, color, --lyric-rest",
        transitionDuration: "800ms",
        transitionTimingFunction: "cubic-bezier(0.25, 0.1, 0.25, 1)",
        willChange: isActive ? "opacity, transform" : "auto",
      }),
      [isActive, isUserScrolling],
    );

    // @hiaaryan: A caption fades with its line but never reaches full strength, and the one
    // above sits a step brighter than the one below. One with its own timed words also
    // turns white while its line is active, so its sung words read as lit like the line's.
    const [aboveStyle, belowStyle] = useMemo(
      () =>
        [isActive ? 0.8 : 0.4, isActive ? 0.7 : 0.3].map(
          (opacity): React.CSSProperties => ({
            opacity,
            transitionProperty: "opacity, color",
            transitionDuration: "500ms",
            transitionTimingFunction: "cubic-bezier(0.25, 0.1, 0.25, 1)",
          }),
        ),
      [isActive],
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
      <div ref={lyricRef} className="w-full" style={lineStyle}>
        <button
          type="button"
          dir={RTL.test(lyric.text) ? "rtl" : "ltr"}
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
            "lyric-text origin-left text-2xl font-semibold tracking-tight rtl:origin-right",
            BIG_TEXT,
            isActive ? "active text-foreground" : "text-foreground/30",
            onSeek && "cursor-pointer hover:text-foreground/80",
            "w-full text-start",
            !onSeek && "cursor-default",
          )}
        >
          {lyric.above && (
            <div
              className={cn(
                "mb-1",
                CAPTION,
                isActive && lyric.aboveWords && "text-foreground",
              )}
              style={aboveStyle}
            >
              {lyric.aboveWords ? (
                <Words words={lyric.aboveWords} active={isActive} />
              ) : (
                lyric.above
              )}
            </div>
          )}

          <div className="text-pretty first-letter:uppercase">
            {lyric.words ? (
              <Words words={lyric.words} active={isActive} />
            ) : (
              lyric.text
            )}
          </div>

          {lyric.below && (
            <div
              className={cn(
                "mt-1",
                CAPTION,
                isActive && lyric.belowWords && "text-foreground",
              )}
              style={belowStyle}
            >
              {lyric.belowWords ? (
                <Words words={lyric.belowWords} active={isActive} />
              ) : (
                lyric.below
              )}
            </div>
          )}
        </button>
      </div>
    );
  },
);

Line.displayName = "Line";
