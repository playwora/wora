"use client";

import * as SliderPrimitive from "@radix-ui/react-slider";
import type * as React from "react";
import { cn } from "@/lib/utils";

function Slider({
  className,
  defaultValue,
  value,
  min = 0,
  max = 100,
  ...props
}: React.ComponentProps<typeof SliderPrimitive.Root>) {
  return (
    <SliderPrimitive.Root
      data-slot="slider"
      defaultValue={defaultValue}
      value={value}
      min={min}
      max={max}
      className={cn(
        "group/slider wora-ts relative flex w-full cursor-pointer touch-none select-none items-center",
        "data-disabled:opacity-50",
        "data-[orientation=vertical]:h-full data-[orientation=vertical]:min-h-44 data-[orientation=vertical]:w-auto data-[orientation=vertical]:flex-col",
        className,
      )}
      {...props}
    >
      <SliderPrimitive.Track
        data-slot="slider-track"
        className={cn(
          "relative h-1.5 w-full grow origin-center overflow-hidden rounded-full bg-foreground/10",
          "wora-ts duration-300! will-change-transform",
          "group-hover/slider:scale-y-125 group-active/slider:scale-y-150",
        )}
      >
        <SliderPrimitive.Range
          data-slot="slider-range"
          className="wora-ts absolute h-full w-auto rounded-full bg-foreground duration-150!"
        />
      </SliderPrimitive.Track>
    </SliderPrimitive.Root>
  );
}

export { Slider };
