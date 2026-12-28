"use client";

import { Slider as SliderBase } from "@base-ui/react/slider";
import type * as React from "react";

import { cn } from "@/lib/utils";

// @hiaaryan: Base UI hands back a tuple for range sliders and a bare number otherwise.
function sliderValue(value: number | readonly number[]) {
  return Array.isArray(value) ? (value[0] ?? 0) : (value as number);
}

function Slider({
  className,
  min = 0,
  max = 100,
  orientation,
  onPreview,
  ...props
}: React.ComponentProps<typeof SliderBase.Root> & {
  // @hiaaryan: The value under the pointer, null once it leaves.
  onPreview?: (value: number | null) => void;
}) {
  const vertical = orientation === "vertical";

  return (
    <SliderBase.Root
      className={cn(className, "group/slider cursor-pointer")}
      min={min}
      max={max}
      orientation={orientation}
      {...props}
    >
      <SliderBase.Control
        className="relative flex size-full items-center justify-center"
        // @hiaaryan: Written straight to a CSS variable: it changes on every pointer move.
        onPointerMove={(event) => {
          const box = event.currentTarget.getBoundingClientRect();
          const share = vertical
            ? (box.bottom - event.clientY) / box.height
            : (event.clientX - box.left) / box.width;
          const along = Math.min(Math.max(share, 0), 1);

          event.currentTarget.style.setProperty("--pointer", `${along * 100}%`);
          onPreview?.(min + along * (max - min));
        }}
        onPointerLeave={() => onPreview?.(null)}
      >
        <SliderBase.Track
          className={cn(
            "relative origin-center overflow-hidden rounded-full bg-foreground/10",
            "wora-ts duration-300! will-change-transform",
            vertical
              ? "h-full w-1.5 group-hover/slider:scale-x-125 group-active/slider:scale-x-150"
              : "h-1.5 w-full grow group-hover/slider:scale-y-125 group-active/slider:scale-y-150",
          )}
        >
          {/* @hiaaryan: Where a click would land. Cut to size where it lies, not slid in: the track
              stops clipping a bar parked outside it while that bar fades. */}
          <div
            className={cn(
              "absolute inset-0 bg-foreground/15 opacity-0 transition-opacity duration-300 group-hover/slider:opacity-100",
              vertical
                ? "[clip-path:inset(calc(100%_-_var(--pointer,0%))_0_0_0_round_1rem)]"
                : "[clip-path:inset(0_calc(100%_-_var(--pointer,0%))_0_0_round_1rem)]",
            )}
          />
          <SliderBase.Indicator
            className={cn(
              "rounded-full bg-foreground duration-150!",
              vertical ? "transition-[height] ease-apple" : "wora-ts",
            )}
          />
        </SliderBase.Track>
        {/* @hiaaryan: Base UI routes pointer input through the thumb; without one the slider is dead. Shown on focus. */}
        <SliderBase.Thumb className="wora-ts size-3 rounded-full bg-foreground opacity-0 outline-none focus-visible:opacity-100" />
      </SliderBase.Control>
    </SliderBase.Root>
  );
}

export { Slider, sliderValue };
