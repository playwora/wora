"use client";

import { HugeiconsIcon } from "@hugeicons/react";
import { BorderBeam } from "border-beam";

import { cn } from "@/lib/utils";

import { PILL } from "./pill";

// @hiaaryan: The side card. Lyrics and queue share its size, blur and edge fade.
export function Panel({
  open,
  children,
  beam,
}: {
  open: boolean;
  children: React.ReactNode;
  // @hiaaryan: Omitted means no beam at all; a boolean wraps the card and drives the animation.
  beam?: boolean;
}) {
  const card = (
    <div className={PILL}>
      <div className="h-[calc(100vh-110px)] w-full mask-y-from-80%">
        {children}
      </div>
    </div>
  );

  return (
    <div
      className={cn(
        "absolute right-10 bottom-10 z-999 w-full max-w-[24.3%]",
        open ? "block" : "hidden",
      )}
    >
      {beam === undefined ? (
        card
      ) : (
        <BorderBeam size="line" active={beam}>
          {card}
        </BorderBeam>
      )}
    </div>
  );
}

// @hiaaryan: One shape for every panel message, so loading and empty read identically.
export function PanelNotice({
  icon,
  iconClassName,
  children,
}: {
  icon: React.ComponentProps<typeof HugeiconsIcon>["icon"];
  iconClassName?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex h-full w-full flex-col items-center justify-center gap-4 py-[45vh]">
      <HugeiconsIcon icon={icon} className={cn("min-h-5", iconClassName)} />
      <p className="w-50 text-center font-sans text-xs font-medium text-pretty opacity-50">
        {children}
      </p>
    </div>
  );
}
