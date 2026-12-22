"use client";

import {
  Backward02Icon,
  Forward02Icon,
  HeartAddIcon,
  PauseIcon,
  PlayIcon,
  ShuffleIcon,
} from "@hugeicons-pro/core-solid-rounded";
import { HugeiconsIcon } from "@hugeicons/react";

import { commands } from "@/bindings";
import { Slider, sliderValue } from "@/components/ui/slider";
import { cn, convertTime } from "@/lib/utils";

// @hiaaryan: The transport buttons, shared by the pill and the full-screen player. Spacing
// is the caller's: the pill packs them together, full screen spreads them under the art.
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

  return (
    <div
      className={cn(
        "flex items-center justify-center [&>svg]:cursor-pointer [&>svg]:text-foreground/50 [&>svg]:hover:text-foreground",
        className,
      )}
    >
      <HugeiconsIcon icon={ShuffleIcon} size={edge} />
      <HugeiconsIcon
        icon={Backward02Icon}
        size={skip}
        // @hiaaryan: The backend picks restart vs. step back; the poll keeps the UI in step.
        onClick={() => void commands.previous()}
      />
      <HugeiconsIcon
        // @hiaaryan: Keyed so the swap mounts a fresh svg. Without it React rewrites the
        // pause bar's path into the triangle in place, and WebKit repaints only the new
        // shape's box, leaving the old bar's edge on screen.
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
      <HugeiconsIcon icon={HeartAddIcon} size={edge} />
    </div>
  );
}

// @hiaaryan: Where you are in the track. A fragment, so each caller lays the two rows out
// itself: the pill stacks them under its buttons, full screen puts the bar first.
export function Scrubber({
  position,
  duration,
  setPosition,
  onScrub,
}: {
  position: number;
  duration: number | null | undefined;
  setPosition: (seconds: number) => void;
  // @hiaaryan: True while the handle is held, so the position poll stands down.
  onScrub: (active: boolean) => void;
}) {
  return (
    <>
      <div className="flex w-full items-center justify-between font-mono text-xs text-foreground/50">
        <p>{convertTime(position)}</p>
        <p>{convertTime(duration)}</p>
      </div>

      <Slider
        value={[position]}
        min={0}
        // @hiaaryan: Base UI rejects max <= min, and duration is absent until a track loads.
        max={Math.max(duration ?? 0, 1)}
        step={1}
        className="w-full"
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
