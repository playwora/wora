"use client";

import { useMemo } from "react";

import { ScrollArea } from "@/components/ui/scroll-area";
import { cn } from "@/lib/utils";

import { BIG_TEXT, CAPTION } from "./line";
import { parsePlain } from "./parse";

// @hiaaryan: Unsynced lyrics: same type as the synced view, but nothing is active, so no follow.
export function PlainView({ lyrics, big }: { lyrics: string; big?: boolean }) {
  const lines = useMemo(() => parsePlain(lyrics), [lyrics]);

  return (
    <div
      data-big={big || undefined}
      className="group/lyrics relative flex h-full w-full items-center justify-center overflow-hidden"
    >
      <ScrollArea
        className="h-full w-full max-w-4xl group-data-big/lyrics:max-w-none"
        viewportClassName="flex flex-col items-center px-6 py-0"
        scrollbar={false}
      >
        {/* @hiaaryan: Half the container, so the first line opens centred; `py-[50vh]` would sit 55px low. */}
        <div className="h-1/2 w-full shrink-0" aria-hidden />

        <div className="flex w-full animate-in flex-col gap-10 duration-500 fade-in-0 group-data-big/lyrics:gap-14">
          {lines.map((line) => (
            <p
              key={line.id}
              dir="auto"
              className={cn(
                "w-full text-2xl font-semibold tracking-tight text-foreground/30",
                BIG_TEXT,
              )}
            >
              {/* @hiaaryan: As dim against the line as a synced line's captions are at rest. */}
              {line.above && (
                <span className={cn("mb-1 block opacity-40", CAPTION)}>
                  {line.above}
                </span>
              )}
              <span className="block first-letter:uppercase">{line.text}</span>
              {line.below && (
                <span className={cn("mt-1 block opacity-30", CAPTION)}>
                  {line.below}
                </span>
              )}
            </p>
          ))}
        </div>

        <div className="h-1/2 w-full shrink-0" aria-hidden />
      </ScrollArea>
    </div>
  );
}
