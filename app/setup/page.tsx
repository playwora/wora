"use client";

import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import Threads from "@/components/ui/threads";
import { format } from "date-fns";
import { motion, AnimatePresence } from "motion/react";
import Image from "next/image";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  FolderMusicIcon,
  LastFmIcon,
} from "@hugeicons-pro/core-twotone-rounded";
import { useState } from "react";
import { Loading03Icon } from "@hugeicons-pro/core-solid-rounded";
import { open } from "@tauri-apps/plugin-dialog";
import { trpc } from "@/lib/trpc";

async function getMetadata(input: string) {
  const metadata = await trpc.metadata.query(input);
  console.log(metadata.message);
}

export default function Page() {
  const [isLoading, setIsLoading] = useState(false);

  return (
    <div className="h-dvh relative">
      <div className="flex items-center h-full">
        <div className="min-w-[110px] px-8 h-full flex items-center justify-start">
          <Image
            src="/wora [text].svg"
            alt="Wora Logo"
            width={110}
            height={50}
            className="object-contain dark:invert-0 invert opacity-90"
          />
        </div>
        <motion.div className="h-full w-full subpixel-antialiased relative mask-x-from-80%">
          <Threads
            amplitude={0.75}
            distance={0}
            enableMouseInteraction={true}
          />
        </motion.div>
      </div>
      <div className="absolute flex flex-col gap-2 bottom-1/4 left-8">
        <div className="flex items-center gap-2">
          <Button
            disabled={isLoading}
            onClick={async () => {
              setIsLoading(true);
              // simulate delay to avoid tauri lagging issue
              await new Promise((resolve) => setTimeout(resolve, 250));
              const file = await open({
                multiple: false,
                directory: false,
              });
              if (file) {
                await getMetadata(file);
              }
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
                    className={`size-4 ${isLoading ? "animate-spin" : ""}`}
                  />
                </div>
              </motion.span>
            </AnimatePresence>
            <span>Select Library Folder</span>
          </Button>
          <span className="opacity-50 text-xs">{"//"}</span>
          <Button>
            <HugeiconsIcon icon={LastFmIcon} className="size-4" />
            Connect Last.fm
          </Button>
        </div>
      </div>
      <div className="absolute w-64 flex items-center gap-4 bottom-6 left-8 text-xs opacity-50">
        <span className="text-nowrap">Scanning Library</span>
        <Slider />
      </div>
      <div className="absolute bottom-6 right-8 text-xs opacity-50">
        Wora. Copyright {format(new Date(), "yyyy.")}
      </div>
    </div>
  );
}
