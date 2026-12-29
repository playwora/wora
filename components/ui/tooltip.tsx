"use client";

import { Tooltip as TooltipBase } from "@base-ui/react/tooltip";

import { cn } from "@/lib/utils";

const Tooltip = TooltipBase.Root;

function TooltipTrigger(
  props: React.ComponentProps<typeof TooltipBase.Trigger>,
) {
  return (
    <TooltipBase.Trigger
      delay={0}
      className="transition active:scale-90"
      {...props}
    />
  );
}

// @hiaaryan: Base UI splits Radix's `Content`: placement goes to `Positioner`, styling to `Popup`.
function TooltipContent({
  className,
  side,
  sideOffset,
  ...props
}: React.ComponentProps<typeof TooltipBase.Popup> &
  Pick<
    React.ComponentProps<typeof TooltipBase.Positioner>,
    "side" | "sideOffset"
  >) {
  return (
    <TooltipBase.Portal>
      <TooltipBase.Positioner side={side} sideOffset={sideOffset}>
        <TooltipBase.Popup
          className={cn(
            "w-fit origin-(--transform-origin) animate-in rounded-(--radius) bg-foreground/10 px-2 py-1 text-xs font-semibold text-balance text-foreground/70 backdrop-blur will-change-[filter,transform] fade-in-0 zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 lite:bg-neutral-800",
            className,
          )}
          {...props}
        />
      </TooltipBase.Positioner>
    </TooltipBase.Portal>
  );
}

export { Tooltip, TooltipContent, TooltipTrigger };
