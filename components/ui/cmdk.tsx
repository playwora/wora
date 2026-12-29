"use client";

import { Dialog } from "@base-ui/react/dialog";
import { Command } from "cmdk";

import { ScrollArea } from "@/components/ui/scroll-area";
import { cn } from "@/lib/utils";

// @hiaaryan: Fixed, so nothing animates a box. Capped so the field cannot leave the top.
const CARD_HEIGHT = "min(20rem, 50vh)";

// @hiaaryan: Base UI's dialog: `Command.Dialog` is the one part of cmdk built on Radix.
export function CommandDialog({
  open,
  onOpenChange,
  label,
  children,
  expanded = false,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  label: string;
  children: React.ReactNode;
  expanded?: boolean;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        {/* @hiaaryan: Scales in without fading: a faded ancestor leaves `backdrop-filter` nothing
            to sample. */}
        <Dialog.Popup
          style={{ "--cmdk-card": CARD_HEIGHT } as React.CSSProperties}
          className="fixed top-1/2 left-1/2 z-9999 flex w-full max-w-lg -translate-x-1/2 -translate-y-1/2 flex-col transition-[scale,opacity] duration-300 ease-out data-closed:scale-95 data-closed:opacity-0 data-starting-style:scale-95"
        >
          {/* @hiaaryan: One transform slides the stack: growing the card laid out every frame and
              dropped frames. */}
          {/* @hiaaryan: Unfiltered: the results are already the database's answer to the query. */}
          <Command
            label={label}
            shouldFilter={false}
            className={cn(
              "flex w-full flex-col gap-2 transition-transform duration-300 ease-out",
              // @hiaaryan: Parked half the card plus the gap lower, so the field reads as centred
              // until results come.
              expanded
                ? "translate-y-0"
                : "translate-y-[calc((var(--cmdk-card)+0.5rem)/2)]",
            )}
          >
            {children}
          </Command>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function CommandInput(
  props: React.ComponentProps<typeof Command.Input>,
) {
  return (
    <div className="relative w-full">
      <Command.Input
        {...props}
        className={cn(
          "h-20 w-full rounded-full px-10 text-2xl shadow-[0_24px_80px] shadow-background select-text focus:outline-none",
          // @hiaaryan: The bare `70%` is a colour hint: black lingers, then eases away.
          "bg-[linear-gradient(to_bottom,var(--background),70%,color-mix(in_oklab,var(--foreground)_10%,transparent))]",
          "backdrop-blur-md placeholder:text-foreground/50",
        )}
      />
      {/* @hiaaryan: A border, so the hairlines bend with each cap, and masked, so they fade out. */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 rounded-full border border-x-transparent border-t-foreground/7 border-b-foreground/15 mask-x-from-88% mask-x-to-98%"
      />
    </div>
  );
}

export function CommandList({
  className,
  header,
  ...props
}: React.ComponentProps<typeof Command.List> & {
  header?: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        // @hiaaryan: The height the stack's offset is calculated from; it must not vary.
        "flex h-(--cmdk-card) w-full flex-col rounded-[38px] border-b-2 border-foreground/10 bg-background/25 shadow-[0_24px_80px] shadow-background backdrop-blur-lg",
        className,
      )}
    >
      {header ? <div className="shrink-0 px-4 pt-4 pb-2">{header}</div> : null}

      <ScrollArea
        // @hiaaryan: `min-h-0` or a flex item refuses to shrink below its content.
        className="min-h-0 w-full grow"
        // @hiaaryan: The shell's `py-15` is for a page, not a card.
        viewportClassName="p-2"
        scrollbar={false}
      >
        <Command.List
          {...props}
          className={cn(
            // @hiaaryan: The sizer grows, not `min-h-full`: a percentage cannot resolve against a
            // minimum height.
            "flex min-h-full w-full flex-col",
            "**:[[cmdk-list-sizer]]:flex **:[[cmdk-list-sizer]]:grow **:[[cmdk-list-sizer]]:flex-col",
          )}
        />
      </ScrollArea>
    </div>
  );
}

export function CommandGroup(
  props: React.ComponentProps<typeof Command.Group>,
) {
  return (
    <Command.Group
      {...props}
      className="w-full *:[[cmdk-group-heading]]:text-xs **:[[cmdk-group-heading]]:px-4 **:[[cmdk-group-heading]]:py-2 **:[[cmdk-group-heading]]:font-mono **:[[cmdk-group-heading]]:opacity-30"
    />
  );
}

export function CommandTabs({
  value,
  onChange,
  options,
}: {
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
}) {
  return (
    <div className="flex w-full items-center gap-2 overflow-x-auto px-2 pt-2">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          // @hiaaryan: Keeps focus in the field, so typing carries on after a filter is picked.
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => onChange(option.value)}
          className={cn(
            "shrink-0 cursor-pointer rounded-full px-4 py-1.5 text-xs text-nowrap",
            value === option.value
              ? "bg-foreground/15 text-foreground"
              : "bg-foreground/5 text-foreground/50 hover:bg-foreground/10",
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

export function CommandItem(props: React.ComponentProps<typeof Command.Item>) {
  return (
    <Command.Item
      {...props}
      className={cn(
        "flex w-full cursor-pointer items-center gap-4 rounded-3xl px-4 py-3 outline-none",
        "data-[disabled=true]:pointer-events-none data-[disabled=true]:opacity-40 data-[selected=true]:bg-foreground/10",
      )}
    />
  );
}
