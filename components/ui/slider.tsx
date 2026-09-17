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
  defaultValue,
  value,
  min,
  max,
  ...props
}: React.ComponentProps<typeof SliderBase.Root>) {
  return (
    <SliderBase.Root
      className={cn(className, "group/slider cursor-pointer")}
      defaultValue={defaultValue}
      value={value}
      min={min}
      max={max}
      {...props}
    >
      <SliderBase.Control className="relative flex h-full w-full items-center">
        <SliderBase.Track
          className={cn(
            "relative h-1.5 w-full grow origin-center overflow-hidden rounded-full bg-foreground/10",
            "wora-ts duration-300! will-change-transform",
            "group-hover/slider:scale-y-125 group-active/slider:scale-y-150",
          )}
        >
          <SliderBase.Indicator className="wora-ts absolute h-full w-auto rounded-full bg-foreground duration-150!" />
        </SliderBase.Track>
        {/* @hiaaryan: Base UI routes pointer input through the thumb; without one the slider is dead. Shown on focus. */}
        <SliderBase.Thumb className="wora-ts size-3 rounded-full bg-foreground opacity-0 outline-none focus-visible:opacity-100" />
      </SliderBase.Control>
    </SliderBase.Root>
  );
}

export { Slider, sliderValue };
