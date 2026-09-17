"use client";

import React, { useCallback, useMemo } from "react";

import { cn } from "@/lib/utils";

import type { LineProps } from "./types";

export const Line = React.memo<LineProps>(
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
              // @hiaaryan: The bracket caption's size and weight, in the line's own slot.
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
