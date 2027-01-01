"use client";

import { useState } from "react";

import { Mark } from "@/components/ui/mark";
import { useTauriEvent } from "@/lib/events";
import { useSystem } from "@/lib/system";
import { version } from "@/package.json";

// @hiaaryan: Its own window, so the rescan's progress arrives from the main one by event.
export default function Splashscreen() {
  const [progress, setProgress] = useState(0);
  const system = useSystem();

  useTauriEvent<number>("scan-progress", setProgress);

  return (
    <main className="flex h-dvh w-full flex-col items-start justify-center gap-5 rounded-2xl bg-background px-10">
      {/* @hiaaryan: The mark's box holds room for its blur: the petals begin a tenth in. */}
      <Mark className="w-14 -translate-x-[10%]" />
      <div className="flex flex-col gap-1">
        <p className="text-sm">Wora</p>
        <p className="font-mono text-xs opacity-30">
          v{version} · {system}
        </p>
      </div>
      <p className="font-mono text-xs opacity-50">
        {progress > 0
          ? `Scanning your library · ${Math.round(progress)}%`
          : "Starting up"}
      </p>
    </main>
  );
}
