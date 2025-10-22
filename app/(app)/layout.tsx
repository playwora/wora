"use client";

import { Sidebar } from "@/components/layout/sidebar";
import { ScrollArea } from "@/components/ui/scroll-area";
import Image from "next/image";
import { Slider } from "@/components/ui/slider";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  Backward02Icon,
  Forward02Icon,
  PauseIcon,
  PlayIcon,
} from "@hugeicons-pro/core-solid-standard";
import {
  AiMicIcon,
  ChartColumnIcon,
  InformationCircleIcon,
  Menu03Icon,
  VolumeHighIcon,
} from "@hugeicons-pro/core-twotone-rounded";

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
      <div className="cursor-default border border-b-2 border-foreground/5 z-999 absolute bottom-10 justify-between backdrop-blur-lg left-0 p-3 flex gap-10 items-center right-0 mx-auto w-[47.5%] h-[70px] will-change-[filter,transform] transform-gpu rounded-3xl wora-ts bg-foreground/10">
        <div className="max-w-[25%] w-full flex items-center gap-3">
          <div className="cursor-pointer relative aspect-square size-12 wora-ts hover:scale-200 hover:origin-bottom-right">
            <Image
              src="/albums/otonoke.jpeg"
              alt="scroll-indicator"
              fill
              className="rounded-xl"
            />
          </div>
          <div className="overflow-hidden w-full mask-r-from-75% flex text-nowrap flex-col font-mono">
            <p className="flex items-center gap-1 text-sm font-medium text-foreground">
              Starboy (ft. Daft Punk)
            </p>
            <p className="text-xs text-foreground/50">The Weeknd</p>
          </div>
        </div>
        <div className="relative w-full px-2 flex flex-col items-center h-full gap-1.5 wora-ts justify-end py-0.5">
          <div className="absolute [&>svg]:hover:text-foreground -top-0.25 [&>svg]:duration-200 [&>svg]:will-change-auto [&>svg]:cursor-pointer gap-6 origin-bottom wora-ts flex items-center justify-center">
            <HugeiconsIcon icon={Backward02Icon} size={20} />
            <HugeiconsIcon icon={PlayIcon} size={24} />
            <HugeiconsIcon icon={Forward02Icon} size={20} />
          </div>
          <div className="text-xs font-mono text-foreground/50 flex items-center justify-between w-full">
            <p>0:10</p>
            <p>3:30</p>
          </div>
          <Slider defaultValue={[10]} max={100} step={1} className="w-full" />
        </div>
        <div className="max-w-[25%] w-full flex items-center justify-end gap-4 pr-4 [&>svg]:size-4.5">
          <HugeiconsIcon icon={VolumeHighIcon} className="size-5!" />
          <span className="text-foreground/50">{"//"}</span>
          <HugeiconsIcon icon={AiMicIcon} />
          <HugeiconsIcon icon={Menu03Icon} />
        </div>
      </div>
    </main>
  );
}
