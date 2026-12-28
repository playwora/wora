"use client";

import { memo, useMemo } from "react";

import { useClock } from "@/lib/clock";
import { cn } from "@/lib/utils";

import type { LineProps, WordProps } from "./types";
import { Words } from "./words";

// @hiaaryan: Switched by `data-big` on the view, so the memoised line never re-renders for it.
export const BIG_TEXT =
  "group-data-big/lyrics:text-[clamp(2.25rem,3vw,4.5rem)] group-data-big/lyrics:leading-tight";
export const CAPTION =
  "text-base text-foreground/50 first-letter:uppercase group-data-big/lyrics:text-[clamp(1.125rem,1.5vw,2.25rem)]";

// @hiaaryan: From the lyric alone, so a Latin caption above an Arabic line does not turn it around.
const RTL = /^[^\p{L}]*[\p{Script=Arabic}\p{Script=Hebrew}]/u;

// @hiaaryan: A window with edges a caption wide: slid along, it dissolves one in from its start
// and out the same way, blurred until it lands. The padding keeps the blur and a held word's glow.
const SWEEP = cn(
  "col-start-1 row-start-1 -m-3 p-3 transition-[mask-position,filter] duration-500 ease-in-out",
  "[mask-size:500%_100%]",
  "[mask-image:linear-gradient(to_right,transparent_20%,black_40%_60%,transparent_80%)]",
);
const WAITING = "blur-[2px] [mask-position:100%] rtl:[mask-position:0%]";
const SUNG = "blur-[2px] [mask-position:0%] rtl:[mask-position:100%]";

// @hiaaryan: One caption at a time, the next taking over between the two. All share one
// cell, so the swap moves nothing, and each is only as wide as its words, so the wipe spans them.
function Asides({ runs, active }: { runs: WordProps[][]; active: boolean }) {
  // @hiaaryan: Halfway through the rest between one caption's last word and the next one's first.
  const swaps = useMemo(
    () =>
      runs
        .slice(1)
        .map((run, index) => (runs[index].at(-1)!.end + run[0].start) / 2),
    [runs],
  );
  const time = useClock(swaps);
  const current = swaps.filter((swap) => swap <= time).length;

  return (
    <div className="grid justify-items-start">
      {runs.map((run, index) => (
        <div
          key={index}
          className={cn(
            SWEEP,
            index === current
              ? "[mask-position:50%] blur-[0px] delay-150"
              : index < current
                ? SUNG
                : WAITING,
          )}
        >
          <Words words={run} active={active} />
        </div>
      ))}
    </div>
  );
}

export const Line = memo(function Line({
  lyric,
  index,
  isActive,
  effectiveActiveIndex,
  shouldAnimateTransform,
  lyricRef,
  onSeek,
  isUserScrolling,
}: LineProps) {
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
      filter: isUserScrolling || isActive ? "blur(0px)" : "blur(2px)",
      // @hiaaryan: `--lyric-rest` rides the same 800ms, or the word mask cuts in on the frame the
      // line lights.
      transitionProperty: "opacity, transform, filter, color, --lyric-rest",
      transitionDuration: "800ms",
      transitionTimingFunction: "cubic-bezier(0.25, 0.1, 0.25, 1)",
      willChange: isActive ? "opacity, transform" : "auto",
    }),
    [isActive, isUserScrolling],
  );

  // @hiaaryan: A caption never reaches full strength; with timed words it turns white while
  // active.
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

  return (
    <div ref={lyricRef} className="w-full" style={lineStyle}>
      <button
        type="button"
        dir={RTL.test(lyric.text) ? "rtl" : "ltr"}
        style={textStyle}
        onClick={() => onSeek(lyric.start / 1000)}
        aria-label={`Seek to ${Math.floor(lyric.start / 1000)} seconds`}
        className={cn(
          "lyric-text w-full origin-left cursor-pointer text-start text-2xl font-semibold tracking-tight hover:text-foreground/80 rtl:origin-right",
          BIG_TEXT,
          isActive ? "active text-foreground" : "text-foreground/30",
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
              <Asides runs={lyric.belowWords} active={isActive} />
            ) : (
              lyric.below.join(" ")
            )}
          </div>
        )}
      </button>
    </div>
  );
});
