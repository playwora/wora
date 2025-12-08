"use client";

import { HugeiconsIcon } from "@hugeicons/react";
import { Loading03Icon } from "@hugeicons-pro/core-solid-rounded";
import {
  FolderMusicIcon,
  LastFmIcon,
} from "@hugeicons-pro/core-twotone-rounded";
import { open } from "@tauri-apps/plugin-dialog";
import { format } from "date-fns";
import { AnimatePresence, motion } from "motion/react";
import Image from "next/image";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import Threads from "@/components/ui/threads";
import { scan } from "@/lib/scan";
import { cn } from "@/lib/utils";

export default function Page() {
  const [isLoading, setIsLoading] = useState(false);

  return (
    <div className="relative h-dvh">
      <div className="flex h-full items-center">
        <div className="flex h-full min-w-[15%] items-center justify-start gap-4 px-8">
          <Image
            src="/wora.png"
            alt="Wora Logo"
            width={42}
            height={50}
            className="object-contain opacity-90 invert dark:invert-0"
          />
          <Image
            src="/wora [text].svg"
            alt="Wora Logo"
            width={100}
            height={100}
            className="object-contain opacity-90 invert dark:invert-0"
          />
        </div>
        <motion.div className="mask-x-from-80% relative h-full w-full subpixel-antialiased">
          <Threads amplitude={0.5} distance={0} enableMouseInteraction={true} />
        </motion.div>
      </div>
      <div className="absolute bottom-1/4 left-8 flex flex-col gap-2">
        <div className="flex items-center gap-2">
          <Button
            disabled={isLoading}
            onClick={async () => {
              setIsLoading(true);
              const folder = await open({
                title: "Select Library Folder",
                multiple: false,
                directory: true,
              });
              if (folder) await scan(folder as string);
              setIsLoading(false);
            }}
          >
            <AnimatePresence mode="wait">
              <motion.span
                key={isLoading ? "loading" : "default"}
                transition={{
                  type: "spring",
                  duration: 0.1,
                  bounce: 0.1,
                }}
                initial={{
                  opacity: 0,
                  y: -10,
                  scale: 0.95,
                }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 10, scale: 0.95 }}
              >
                <div className="flex items-center gap-2">
                  <HugeiconsIcon
                    icon={isLoading ? Loading03Icon : FolderMusicIcon}
                    className={cn("size-4", isLoading && "animate-spin")}
                  />
                </div>
              </motion.span>
            </AnimatePresence>
            <span>Select Library Folder</span>
          </Button>
          <span className="text-xs opacity-50">{"//"}</span>
          <Button>
            <HugeiconsIcon icon={LastFmIcon} className="size-4" />
            Connect Last.fm
          </Button>
        </div>
      </div>
      <div className="absolute bottom-6 left-8 flex w-64 items-center gap-4 text-xs opacity-50">
        <span className="text-nowrap">Synchronizing Library</span>
        <Slider />
      </div>
      <div className="absolute right-8 bottom-6 flex items-center gap-2">
        <Image
          src="/wora.png"
          alt="Wora Logo"
          width={18}
          height={18}
          className="object-contain opacity-90 invert dark:invert-0"
        />
        <span className="text-xs opacity-50">
          Wora. Copyright {format(new Date(), "yyyy.")}
        </span>
      </div>
    </div>
  );
}
