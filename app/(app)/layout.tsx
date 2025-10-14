"use client";

import { Sidebar } from "@/components/layout/sidebar";
import { ScrollArea } from "@/components/ui/scroll-area";
import Image from "next/image";
import { Slider } from "@/components/ui/slider";
import { FastForwardIcon, PauseIcon, RewindIcon } from "@phosphor-icons/react";

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <main className="font-sans relative w-full h-dvh">
      <ScrollArea className="relative w-full h-full">
        <Sidebar />
        <div className="pl-20 pr-10">{children}</div>
      </ScrollArea>
      {/* player UI */}
      <div className="cursor-default z-50 absolute bottom-16 justify-between backdrop-blur-lg left-0 p-3 flex gap-3 items-center right-0 mx-auto w-[45%] h-[70px] will-change-[filter,transform] transform-gpu rounded-3xl wora-ts bg-foreground/10">
        <div className="flex items-center gap-3">
          <div className="cursor-pointer relative aspect-square size-12 wora-ts hover:scale-200 hover:origin-bottom-right">
            <Image
              src="/albums/otonoke.jpeg"
              alt="scroll-indicator"
              fill
              className="rounded-xl"
            />
          </div>
          <div className="max-w-fit flex flex-col font-mono">
            <p className="text-sm font-medium text-foreground">Starboy</p>
            <p className="text-xs text-muted-foreground">The Weeknd</p>
          </div>
        </div>
        <div className="w-[40%] absolute right-0 left-0 flex flex-col items-center bottom-[23.5%] gap-1.5 wora-ts justify-center my-auto mx-auto">
          <div className="relative text-xs font-mono text-foreground/50 flex items-center justify-between w-full">
            <p className="origin-left scale-95">0:10</p>
            <p className="origin-right scale-95">3:30</p>
            <div className="absolute [&>svg]:hover:text-foreground [&>svg]:duration-200 [&>svg]:will-change-auto [&>svg]:cursor-pointer gap-6 -top-3 origin-bottom wora-ts mx-auto left-0 right-0 flex items-center justify-center">
              <RewindIcon size={20} weight="fill" />
              <PauseIcon size={20} weight="fill" />
              <FastForwardIcon size={20} weight="fill" />
            </div>
          </div>
          <Slider defaultValue={[50]} max={100} step={1} className="w-full" />
        </div>
      </div>
    </main>
  );
}
