"use client";

export default function SetupLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  <BootSidecar />;
  return <main className="font-mono relative w-full h-dvh">{children}</main>;
}

import { useEffect } from "react";

export function BootSidecar() {
  useEffect(() => {
    const isTauri = typeof window !== "undefined" && "__TAURI_IPC__" in window;
    if (!isTauri) return;

    (async () => {
      // lazy import to avoid bundling in web
      const { Command } = await import("@tauri-apps/plugin-shell");
      try {
        // fire-and-forget: starts `src-tauri/binaries/server-<triple>`
        const cmd = Command.sidecar("binaries/server", []);
        // Optional: just start; don't .execute() to avoid waiting on exit
        cmd.spawn(); // keep it running
      } catch (e) {
        console.error("Failed to start TRPC sidecar:", e);
      }
    })();
  }, []);

  return null;
}
