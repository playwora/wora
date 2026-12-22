"use client";

import { useState } from "react";

import { Logo } from "@/components/ui/logo";
import { Progress } from "@/components/ui/progress";
import { useTauriEvent } from "@/lib/events";

// @hiaaryan: Its own window, so the rescan's progress arrives from the main one by event.
export default function Splashscreen() {
  const [progress, setProgress] = useState(0);

  useTauriEvent<number>("scan-progress", setProgress);

  return (
    <main className="flex h-dvh w-full flex-col items-center justify-center gap-5 rounded-2xl bg-background px-10">
      <Logo width={34} height={40} alt="" />
      <div className="flex w-full flex-col items-center gap-3">
        <Progress className="w-full" value={progress} max={100} />
        <p className="font-mono text-xs opacity-30">
          {progress > 0
            ? `Scanning your library · ${Math.round(progress)}%`
            : "Starting up"}
        </p>
      </div>
    </main>
  );
}
