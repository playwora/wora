"use client";

import {
  Backward02Icon,
  Forward02Icon,
  PauseIcon,
  PlayIcon,
  RepeatIcon,
  RepeatOne01Icon,
  ShuffleIcon,
} from "@hugeicons-pro/core-solid-rounded";
import { HugeiconsIcon } from "@hugeicons/react";

import { commands } from "@/bindings";
import { Slider, sliderValue } from "@/components/ui/slider";
import { cycleRepeat, shuffle, useRepeat, useShuffle } from "@/lib/playback";
import { cn, convertTime } from "@/lib/utils";

export function Buttons({
  playing,
  big,
  className,
}: {
  playing: boolean;
  big?: boolean;
  className?: string;
}) {
  // @hiaaryan: The outer pair, the skips, then play.
  const [edge, skip, play] = big ? [20, 30, 38] : [14, 18, 20];
  const shuffling = useShuffle();
  const repeat = useRepeat();

  return (
    <div
      className={cn(
        "flex items-center justify-center [&>svg]:cursor-pointer [&>svg]:text-foreground/50 [&>svg]:hover:text-foreground [&>svg[aria-pressed=true]]:text-foreground",
        className,
      )}
    >
      <HugeiconsIcon
        icon={ShuffleIcon}
        size={edge}
        aria-pressed={shuffling}
        onClick={() => void shuffle(!shuffling)}
      />
      <HugeiconsIcon
        icon={Backward02Icon}
        size={skip}
        // @hiaaryan: The backend picks restart vs. step back; the poll keeps the UI in step.
        onClick={() => void commands.previous()}
      />
      <HugeiconsIcon
        // @hiaaryan: Keyed to mount a fresh svg: WebKit repaints only the new path's box, leaving
        // the old edge.
        key={playing ? "pause" : "play"}
        icon={playing ? PauseIcon : PlayIcon}
        onClick={() => {
          // @hiaaryan: `playback-change` flips the icon, so nothing is set here.
          void (playing ? commands.pause() : commands.play());
        }}
        size={play}
      />
      <HugeiconsIcon
        icon={Forward02Icon}
        size={skip}
        onClick={() => void commands.next()}
      />
      {/* @hiaaryan: Off, then the whole queue, then the one track. Keyed as play is above. */}
      <HugeiconsIcon
        key={repeat}
        icon={repeat === "one" ? RepeatOne01Icon : RepeatIcon}
        size={edge}
        aria-pressed={repeat !== "off"}
        onClick={() => void cycleRepeat()}
      />
    </div>
  );
}

// @hiaaryan: A fragment, so each caller lays the two rows out itself.
export function Scrubber({
  position,
  duration,
  setPosition,
  onScrub,
  onPreview,
}: {
  position: number;
  duration: number | null | undefined;
  setPosition: (seconds: number) => void;
  // @hiaaryan: True while the handle is held, so the position poll stands down.
  onScrub: (active: boolean) => void;
  // @hiaaryan: The second under the pointer, null once it leaves.
  onPreview?: (seconds: number | null) => void;
}) {
  return (
    <>
      <div className="flex w-full items-center justify-between font-mono text-xs text-foreground/50">
        <p>{convertTime(position)}</p>
        <p>{convertTime(duration)}</p>
      </div>

      <Slider
        value={[position]}
        // @hiaaryan: Base UI rejects max <= min, and duration is absent until a track loads.
        max={Math.max(duration ?? 0, 1)}
        className="w-full"
        onPreview={onPreview}
        onValueChange={(v) => {
          onScrub(true);
          setPosition(sliderValue(v));
        }}
        onValueCommitted={(v) => {
          const target = sliderValue(v);
          setPosition(target);
          onScrub(false);
          void commands.seek(target);
        }}
      />
    </>
  );
}
