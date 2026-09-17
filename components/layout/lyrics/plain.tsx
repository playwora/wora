"use client";

import { useMemo } from "react";

import { ScrollArea } from "@/components/ui/scroll-area";
import { cn } from "@/lib/utils";

import { parsePlain } from "./parse";

// @hiaaryan: Unsynced lyrics: same type as the synced view, but nothing is active, so no follow.
export function PlainView({ lyrics }: { lyrics: string }) {
  const lines = useMemo(() => parsePlain(lyrics), [lyrics]);

  return (
    <div className="relative flex h-full w-full items-center justify-center overflow-hidden">
      <ScrollArea
        className="h-full w-full max-w-4xl"
        viewportClassName="flex flex-col items-center px-6 py-0"
        scrollbar={false}
      >
        {/* @hiaaryan: Half the container, so the first line opens centred; `py-[50vh]` would sit 55px low. */}
        <div className="h-1/2 w-full shrink-0" aria-hidden />

        <div className="flex w-full animate-in flex-col gap-10 duration-500 fade-in-0">
          {lines.map((line) => (
            <p
              key={line.id}
              className={cn(
                "w-full origin-left text-left text-2xl font-semibold tracking-tight text-foreground/30 first-letter:uppercase",
                line.section && "text-base font-normal text-foreground/50",
              )}
            >
              {line.text}
            </p>
          ))}
        </div>

        <div className="h-1/2 w-full shrink-0" aria-hidden />
      </ScrollArea>
    </div>
  );
}
