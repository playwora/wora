"use client";

import Image from "next/image";
import { useState } from "react";

import { Progress } from "@/components/ui/progress";
import { useTauriEvent } from "@/lib/events";

// @hiaaryan: Its own window, so the rescan's progress arrives from the main one by event.
export default function Splashscreen() {
  const [progress, setProgress] = useState(0);

  useTauriEvent<number>("scan-progress", setProgress);

  return (
    <main className="flex h-dvh w-full flex-col items-center justify-center gap-5 rounded-2xl bg-background px-10">
      <Image
        src="/wora.png"
        alt=""
        width={34}
        height={40}
        className="object-contain opacity-90 invert dark:invert-0"
      />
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
