"use client";

import * as React from "react";
import * as ScrollAreaPrimitive from "@radix-ui/react-scroll-area";

import { cn } from "@/lib/utils";
import GradualBlurMemo from "./gradual-blur";

type ScrollAreaProps = React.ComponentPropsWithoutRef<
  typeof ScrollAreaPrimitive.Root
> & {
  blur?: boolean;
  hidethumb?: boolean;
};

const ScrollArea = React.forwardRef<
  React.ComponentRef<typeof ScrollAreaPrimitive.Root>,
  ScrollAreaProps
>(({ className, blur = false, hidethumb = false, children, ...props }, ref) => {
  return (
    <ScrollAreaPrimitive.Root
      ref={ref}
      className={cn("relative overflow-hidden", className)}
      {...props}
    >
      <ScrollAreaPrimitive.Viewport className="h-full w-full rounded-(--radius)">
        {children}
      </ScrollAreaPrimitive.Viewport>
      <ScrollBar hidethumb={hidethumb} />
      <ScrollAreaPrimitive.Corner />
      {blur && (
        <>
          <GradualBlurMemo
            target="page"
            position="top"
            height="4.25rem"
            strength={2.5}
            divCount={5}
            curve="linear"
            exponential
            gpuOptimized
            opacity={1}
            zIndex={40}
          />
          <GradualBlurMemo
            target="page"
            position="bottom"
            height="4.25rem"
            strength={2.5}
            divCount={5}
            curve="linear"
            exponential
            gpuOptimized
            opacity={1}
            zIndex={40}
          />
        </>
      )}
    </ScrollAreaPrimitive.Root>
  );
});
ScrollArea.displayName = ScrollAreaPrimitive.Root.displayName;

type ScrollBarProps = React.ComponentPropsWithoutRef<
  typeof ScrollAreaPrimitive.ScrollAreaScrollbar
> & {
  hidethumb?: boolean;
};

const ScrollBar = React.forwardRef<
  React.ComponentRef<typeof ScrollAreaPrimitive.ScrollAreaScrollbar>,
  ScrollBarProps
>(
  (
    { className, hidethumb = false, orientation = "vertical", ...props },
    ref,
  ) => (
    <ScrollAreaPrimitive.ScrollAreaScrollbar
      ref={ref}
      orientation={orientation}
      className={cn(
        "z-50 flex touch-none select-none",
        "animate-in fade-in transition-all duration-500 data-[state=hidden]:animate-out data-[state=hidden]:fade-out",
        orientation === "vertical" &&
          "h-full w-2.5 border-l border-l-transparent p-px",
        orientation === "horizontal" &&
          "h-2.5 flex-col border-t border-t-transparent p-px",
        className,
      )}
      {...props}
    >
      {hidethumb ? null : (
        <ScrollAreaPrimitive.ScrollAreaThumb className="relative flex-1 rounded-full bg-gray-100 dark:bg-neutral-900" />
      )}
    </ScrollAreaPrimitive.ScrollAreaScrollbar>
  ),
);
ScrollBar.displayName = ScrollAreaPrimitive.ScrollAreaScrollbar.displayName;

export { ScrollArea, ScrollBar };
