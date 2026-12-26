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
  min = 0,
  max = 100,
  onPreview,
  ...props
}: React.ComponentProps<typeof SliderBase.Root> & {
  // @hiaaryan: The value under the pointer, null once it leaves.
  onPreview?: (value: number | null) => void;
}) {
  return (
    <SliderBase.Root
      className={cn(className, "group/slider cursor-pointer")}
      defaultValue={defaultValue}
      value={value}
      min={min}
      max={max}
      {...props}
    >
      <SliderBase.Control
        className="relative flex h-full w-full items-center"
        // @hiaaryan: Written straight to a CSS variable: it changes on every pointer move.
        onPointerMove={(event) => {
          const { left, width } = event.currentTarget.getBoundingClientRect();
          const along = Math.min(
            Math.max((event.clientX - left) / width, 0),
            1,
          );

          event.currentTarget.style.setProperty("--pointer", `${along * 100}%`);
          onPreview?.(min + along * (max - min));
        }}
        onPointerLeave={() => onPreview?.(null)}
      >
        <SliderBase.Track
          className={cn(
            "relative h-1.5 w-full grow origin-center overflow-hidden rounded-full bg-foreground/10",
            "wora-ts duration-300! will-change-transform",
            "group-hover/slider:scale-y-125 group-active/slider:scale-y-150",
          )}
        >
          {/* @hiaaryan: Where a click would land. Slid in by a transform, so following the pointer
              is no layout. */}
          <div className="absolute inset-0 -translate-x-[calc(100%-var(--pointer,0%))] rounded-full bg-foreground/15 opacity-0 transition-opacity duration-300 group-hover/slider:opacity-100" />
          <SliderBase.Indicator className="wora-ts rounded-full bg-foreground duration-150!" />
        </SliderBase.Track>
        {/* @hiaaryan: Base UI routes pointer input through the thumb; without one the slider is dead. Shown on focus. */}
        <SliderBase.Thumb className="wora-ts size-3 rounded-full bg-foreground opacity-0 outline-none focus-visible:opacity-100" />
      </SliderBase.Control>
    </SliderBase.Root>
  );
}

export { Slider, sliderValue };
