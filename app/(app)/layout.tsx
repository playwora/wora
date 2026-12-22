"use client";

import { Player } from "@/components/layout/player/player";
import { Search } from "@/components/layout/search";
import { Sidebar } from "@/components/layout/sidebar";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useScrollMemory } from "@/lib/scroll-memory";

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const viewport = useScrollMemory();

  return (
    <main className="relative flex h-dvh w-full">
      <Sidebar />
      <ScrollArea blur viewportRef={viewport} className="h-full w-full px-16">
        {children}
      </ScrollArea>
      <Player />
      <Search />
    </main>
  );
}
