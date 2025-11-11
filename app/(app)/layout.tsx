"use client";

import { Player } from "@/components/layout/player";
import { Sidebar } from "@/components/layout/sidebar";
import { ScrollArea } from "@/components/ui/scroll-area";

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <main className="flex font-sans relative w-full h-dvh">
      <Sidebar />
      <ScrollArea className="relative w-full h-full">
        {children}
        <Player />
      </ScrollArea>
    </main>
  );
}
