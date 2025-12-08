"use client";

import { Player } from "@/components/layout/player";
import { Sidebar } from "@/components/layout/sidebar";
import { ScrollArea } from "@/components/ui/scroll-area";
import { db } from "@/lib/db/proxy";
import { albums } from "@/lib/db/schema";
import Image from "next/image";
import { useEffect } from "react";

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <main className="relative flex h-dvh w-full font-sans">
      <Sidebar />
      <ScrollArea blur className="h-full w-full">
        {children}
      </ScrollArea>
      <Player />
    </main>
  );
}
