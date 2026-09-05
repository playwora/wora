"use client";

import { Tooltip as TooltipBase } from "@base-ui/react/tooltip";
import type * as React from "react";

import { cn } from "@/lib/utils";

function TooltipProvider({
  delay = 0,
  ...props
}: React.ComponentProps<typeof TooltipBase.Provider>) {
  return <TooltipBase.Provider delay={delay} {...props} />;
}

function Tooltip({ ...props }: React.ComponentProps<typeof TooltipBase.Root>) {
  return (
    <TooltipProvider>
      <TooltipBase.Root {...props} />
    </TooltipProvider>
  );
}

function TooltipTrigger({
  ...props
}: React.ComponentProps<typeof TooltipBase.Trigger>) {
  return (
    <TooltipBase.Trigger
      className="transition active:scale-90"
      data-slot="tooltip-trigger"
      {...props}
    />
  );
}

/**
 * Base UI splits Radix's `Content` in two: `Positioner` owns placement, `Popup`
 * owns the box. Placement props are forwarded to the former so callers keep the
 * `side` / `sideOffset` API they had.
 */
function TooltipContent({
  className,
  side,
  sideOffset = 0,
  align,
  alignOffset,
  children,
  ...props
}: React.ComponentProps<typeof TooltipBase.Popup> &
  Pick<
    React.ComponentProps<typeof TooltipBase.Positioner>,
    "side" | "sideOffset" | "align" | "alignOffset"
  >) {
  return (
    <TooltipBase.Portal>
      <TooltipBase.Positioner
        side={side}
        sideOffset={sideOffset}
        align={align}
        alignOffset={alignOffset}
      >
        <TooltipBase.Popup
          data-slot="tooltip-content"
          className={cn(
            "z-50 w-fit origin-(--transform-origin) animate-in rounded-(--radius) bg-foreground/10 px-2 py-1 text-xs font-semibold text-balance text-foreground/70 backdrop-blur will-change-[filter,transform] fade-in-0 zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2",
            className,
          )}
          {...props}
        >
          {children}
        </TooltipBase.Popup>
      </TooltipBase.Positioner>
    </TooltipBase.Portal>
  );
}

export { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger };
