"use client";

import { ScrollArea as ScrollAreaBase } from "@base-ui/react/scroll-area";
import * as React from "react";

import { cn } from "@/lib/utils";

import GradualBlurMemo from "./gradual-blur";

type ScrollAreaProps = React.ComponentPropsWithoutRef<
  typeof ScrollAreaBase.Root
> & {
  blur?: boolean;
  // @hiaaryan: The element that actually scrolls; `ref` reaches the root instead.
  viewportRef?: React.Ref<HTMLDivElement>;
  // @hiaaryan: Defaults suit the page shell; panels override the padding.
  viewportClassName?: string;
  // @hiaaryan: Panels scroll without one — the card's own edge fade is the affordance.
  scrollbar?: boolean;
};

const ScrollArea = React.forwardRef<
  React.ComponentRef<typeof ScrollAreaBase.Root>,
  ScrollAreaProps
>(
  (
    {
      className,
      blur = false,
      viewportRef,
      viewportClassName,
      scrollbar = true,
      children,
      ...props
    },
    ref,
  ) => {
    return (
      <ScrollAreaBase.Root
        ref={ref}
        className={cn("relative overflow-hidden", className)}
        {...props}
      >
        <ScrollAreaBase.Viewport
          ref={viewportRef}
          className={cn(
            "h-full w-full rounded-(--radius) py-15",
            viewportClassName,
          )}
        >
          {children}
        </ScrollAreaBase.Viewport>
        {scrollbar && (
          <>
            <ScrollAreaBase.Scrollbar className="wora-ts pointer-events-none m-4.5 my-auto flex h-[calc(100%-13.25rem)] w-1.5 justify-center rounded bg-foreground/10 opacity-0 transition-opacity data-hovering:pointer-events-auto data-hovering:opacity-100 data-hovering:delay-0 data-scrolling:pointer-events-auto data-scrolling:opacity-100 data-scrolling:duration-0">
              <ScrollAreaBase.Thumb className="w-full rounded bg-foreground/20" />
            </ScrollAreaBase.Scrollbar>
            <ScrollAreaBase.Corner />
          </>
        )}
        {blur && (
          <>
            <GradualBlurMemo
              target="page"
              position="top"
              height="3.25rem"
              strength={2}
              divCount={3}
              curve="linear"
              exponential
              gpuOptimized
              opacity={1}
              zIndex={40}
            />
            <GradualBlurMemo
              target="page"
              position="bottom"
              height="3.25rem"
              strength={2}
              divCount={3}
              curve="linear"
              exponential
              gpuOptimized
              opacity={1}
              zIndex={40}
            />
          </>
        )}
      </ScrollAreaBase.Root>
    );
  },
);
ScrollArea.displayName = "ScrollArea";

export { ScrollArea };
