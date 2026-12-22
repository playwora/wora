"use client";

import { Dialog } from "@base-ui/react/dialog";
import { Command } from "cmdk";

import { Beam } from "@/components/ui/beam";
import { FIELD, FieldLines } from "@/components/ui/field";
import { ScrollArea } from "@/components/ui/scroll-area";
import { cn } from "@/lib/utils";

// @hiaaryan: Fixed, and known to the stack's offset: the card never resizes, so nothing in the
// palette has to animate a box. Capped against the window so the field cannot leave the top.
const CARD_HEIGHT = "min(20rem, 50vh)";

// @hiaaryan: Base UI's dialog, not cmdk's — `Command.Dialog` is the one part of cmdk built
// on Radix, and nothing else in this app is. Everything below it is plain divs.
export function CommandDialog({
  open,
  onOpenChange,
  label,
  children,
  shouldFilter,
  expanded = false,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  label: string;
  children: React.ReactNode;
  // @hiaaryan: Off when the caller has already narrowed the list, so cmdk does not filter twice.
  shouldFilter?: boolean;
  // @hiaaryan: True once there are results to show, which slides the stack up to make room.
  expanded?: boolean;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        {/* @hiaaryan: Stacked pills, the way the player's two rows are built. The card's slot
            is always in the layout, so this popup never changes size and its centring translate
            is resolved once. Nothing here animates a box — see the stack below.

            Asymmetric on purpose. Coming in it only scales: an ancestor below full opacity
            renders its subtree as an isolated group, and a `backdrop-filter` inside one has no
            page left to sample, so fading in left the field's blur inert until the fade ended.
            Going out it fades as well — by then there is no blur left to protect, and without it
            the popup shrank a little and then vanished mid-animation.

            No backdrop element: the dialog is still modal, so Base UI blocks outside interaction
            and closes on an outside press by itself. The card and the field blur the page behind
            them, which is the dimming this would otherwise have painted. */}
        <Dialog.Popup
          style={{ "--cmdk-card": CARD_HEIGHT } as React.CSSProperties}
          className="fixed top-1/2 left-1/2 z-9999 flex w-full max-w-lg -translate-x-1/2 -translate-y-1/2 flex-col transition-[scale,opacity] duration-300 ease-apple data-closed:scale-95 data-closed:opacity-0 data-starting-style:scale-95"
        >
          {/* @hiaaryan: The whole stack slides on one transform. Growing the card instead meant
              laying out every frame and re-sampling its backdrop filter at a new size, which is
              what dropped frames and read as a snag at the end. A transform touches neither. */}
          <Command
            label={label}
            shouldFilter={shouldFilter}
            className={cn(
              "flex w-full flex-col gap-2 transition-transform duration-300 ease-apple",
              // @hiaaryan: Parked half the card plus the gap lower, so the field reads as centred
              // while the card waits below the fold, then slides up to reveal it.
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

// @hiaaryan: The homepage pill, down to the masked hairlines, so the palette opens on a
// field that is already familiar. The lines are inset by the cap radius and fade before it.
export function CommandInput({
  className,
  ...props
}: React.ComponentProps<typeof Command.Input>) {
  return (
    <div className="relative w-full">
      <Command.Input
        {...props}
        className={cn(
          FIELD,
          "to-background/15 backdrop-blur-md placeholder:text-foreground/50",
          className,
        )}
      />
      <FieldLines />
    </div>
  );
}

// @hiaaryan: The results surface. Same card as the player's pills, scrolling the way every
// other panel in the app does. `className` lands on the card, since that is what callers style.
export function CommandList({
  className,
  beam,
  header,
  ...props
}: React.ComponentProps<typeof Command.List> & {
  // @hiaaryan: Omitted means no beam at all; a boolean wraps the card and drives the animation.
  // Same contract as the player's `Panel`, which beams the lyrics card while it is looking up.
  beam?: boolean;
  // @hiaaryan: Pinned above the results rather than scrolling away with them.
  header?: React.ReactNode;
}) {
  const card = (
    <div
      className={cn(
        // @hiaaryan: The height the stack's offset is calculated from; it must not vary.
        // The fill matches where the field's gradient ends, so the seam between the two
        // continues rather than restarting — move one of those values and move the other.
        "flex h-(--cmdk-card) w-full flex-col rounded-[38px] border-b-2 border-foreground/10 bg-background/15 shadow-2xl shadow-background/50 backdrop-blur-md",
        className,
      )}
    >
      {/* @hiaaryan: Outside the scroller, so the filters stay put while results move under them. */}
      {header ? <div className="shrink-0 px-4 pt-4 pb-2">{header}</div> : null}

      <ScrollArea
        // @hiaaryan: `min-h-0` or a flex item refuses to shrink below its content.
        className="min-h-0 w-full grow"
        // @hiaaryan: The shell's `py-15` is for a page, not a card.
        viewportClassName="h-full w-full p-2"
        // @hiaaryan: Panels go without one; the card's own edge is the affordance.
        scrollbar={false}
      >
        <Command.List
          {...props}
          className={cn(
            // @hiaaryan: A column at least as tall as the viewport, so an empty state can fill the
            // card. The sizer grows rather than taking `min-h-full`: a percentage cannot resolve
            // against a parent whose own height is only a minimum.
            "flex min-h-full w-full flex-col",
            "**:[[cmdk-list-sizer]]:flex **:[[cmdk-list-sizer]]:grow **:[[cmdk-list-sizer]]:flex-col",
          )}
        />
      </ScrollArea>
    </div>
  );

  return <Beam active={beam}>{card}</Beam>;
}

// @hiaaryan: Headings match a page's subtitle, so sections read the same everywhere.
export function CommandGroup({
  className,
  ...props
}: React.ComponentProps<typeof Command.Group>) {
  return (
    <Command.Group
      {...props}
      className={cn(
        "w-full *:[[cmdk-group-heading]]:text-xs **:[[cmdk-group-heading]]:px-4 **:[[cmdk-group-heading]]:py-2 **:[[cmdk-group-heading]]:font-mono **:[[cmdk-group-heading]]:opacity-30",
        className,
      )}
    />
  );
}

// @hiaaryan: Filter pills, in the shape of the ones macOS uses above its own results. Sized
// down from the app's other pills, since several sit in a row inside a card.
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
          // @hiaaryan: The field keeps focus, so a filter can be picked mid-sentence and typing
          // carries on. Without this the click lands on the button and the next keystroke is lost.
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

// @hiaaryan: A track row's shape. Keyboard selection and hover land on the same style, since
// cmdk drives `data-selected` for both.
export function CommandItem({
  className,
  ...props
}: React.ComponentProps<typeof Command.Item>) {
  return (
    <Command.Item
      {...props}
      className={cn(
        "flex w-full cursor-pointer items-center gap-4 rounded-3xl px-4 py-3 text-xs text-nowrap outline-none",
        "data-[disabled=true]:pointer-events-none data-[disabled=true]:opacity-40 data-[selected=true]:bg-foreground/10",
        className,
      )}
    />
  );
}

// @hiaaryan: The card's own hairline, faded at both ends like the input's.
export function CommandSeparator({
  className,
  ...props
}: React.ComponentProps<typeof Command.Separator>) {
  return (
    <Command.Separator
      {...props}
      className={cn(
        "my-2 h-px w-full bg-foreground/10 mask-x-from-70%",
        className,
      )}
    />
  );
}
