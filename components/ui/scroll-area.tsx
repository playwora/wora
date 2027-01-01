"use client";

import { ScrollArea as ScrollAreaBase } from "@base-ui/react/scroll-area";

import { cn } from "@/lib/utils";

import GradualBlur from "./gradual-blur";

// @hiaaryan: Across the whole window and not just this area, or the strip ends in a
// hard line where the sidebar begins.
const FIXED = { position: "fixed" } as const;

export function ScrollArea({
  className,
  blur = false,
  viewportRef,
  viewportClassName,
  scrollbar = true,
  children,
  ...props
}: React.ComponentProps<typeof ScrollAreaBase.Root> & {
  // @hiaaryan: Blurs the page away under the title bar and the dock.
  blur?: boolean;
  // @hiaaryan: The element that actually scrolls; `ref` reaches the root instead.
  viewportRef?: React.Ref<HTMLDivElement>;
  // @hiaaryan: Defaults suit the page shell; panels override the padding.
  viewportClassName?: string;
  // @hiaaryan: Panels scroll without one: the card's own edge fade is the affordance.
  scrollbar?: boolean;
}) {
  return (
    <ScrollAreaBase.Root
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
      {scrollbar ? (
        <ScrollAreaBase.Scrollbar className="wora-ts pointer-events-none mx-4.5 my-auto flex h-[calc(100%-13.25rem)] w-1.5 justify-center rounded bg-foreground/10 opacity-0 data-hovering:pointer-events-auto data-hovering:opacity-100 data-scrolling:pointer-events-auto data-scrolling:opacity-100">
          <ScrollAreaBase.Thumb className="w-full rounded bg-foreground/20" />
        </ScrollAreaBase.Scrollbar>
      ) : null}
      {blur
        ? (["top", "bottom"] as const).map((edge) => (
            <GradualBlur
              key={edge}
              position={edge}
              height="4.5rem"
              tint="rgb(0 0 0 / 0.6)"
              zIndex={140}
              style={FIXED}
            />
          ))
        : null}
    </ScrollAreaBase.Root>
  );
}
