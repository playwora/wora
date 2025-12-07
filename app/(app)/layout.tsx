"use client";

import { Player } from "@/components/layout/player";
import { Sidebar } from "@/components/layout/sidebar";
import { ScrollArea } from "@/components/ui/scroll-area";
import Image from "next/image";

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <main className="relative flex font-sans w-full h-dvh">
      <Sidebar />
      <ScrollArea blur className="w-full h-full">
        {children}
      </ScrollArea>
      <Player />
    </main>
  );
}
