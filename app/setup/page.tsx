"use client";

import {
  ArrowDownRight01Icon,
  FolderMusicIcon,
  Loading03Icon,
} from "@hugeicons-pro/core-bulk-rounded";
import { HugeiconsIcon } from "@hugeicons/react";
import { open } from "@tauri-apps/plugin-dialog";
import { format } from "date-fns";
import { AnimatePresence, motion } from "motion/react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import Threads from "@/components/ui/threads";
import { setLibraryFolder } from "@/lib/db/queries";
import { log } from "@/lib/logger";
import { BLUR_SWAP } from "@/lib/motion";
import { wholePercent } from "@/lib/progress";
import { scan } from "@/lib/scan";
import { cn } from "@/lib/utils";

export default function Page() {
  const router = useRouter();
  const [isLoading, setIsLoading] = useState(false);
  const [progress, setProgress] = useState(0);

  return (
    <div className="relative h-dvh">
      <div className="flex h-full items-center">
        <div className="flex h-full min-w-[15%] items-center justify-start gap-4 px-8 text-3xl leading-0 font-medium">
          <Image
            src="/wora.png"
            alt="Wora Logo"
            width={42}
            height={50}
            className="object-contain opacity-90 invert dark:invert-0"
          />
          Wora
        </div>
        <motion.div className="relative h-full w-full mask-x-from-80% subpixel-antialiased">
          <Threads amplitude={0.5} distance={0} enableMouseInteraction={true} />
        </motion.div>
      </div>
      <div className="absolute bottom-1/4 left-8 flex flex-col gap-4">
        <span className="flex items-center gap-1 text-xs opacity-50">
          <HugeiconsIcon icon={ArrowDownRight01Icon} className="size-3.5" />
          Get started with your library{" "}
        </span>
        <div className="flex items-center gap-2">
          <Button
            disabled={isLoading}
            className="w-48"
            onClick={async () => {
              const folder = await open({
                title: "Select Library Folder",
                multiple: false,
                directory: true,
              });
              if (!folder) return;

              setIsLoading(true);
              setProgress(0);

              try {
                await scan(folder as string, wholePercent(setProgress));
                // @hiaaryan: Saved only after a scan succeeds, so a failed one is not remembered.
                await setLibraryFolder(folder as string);
                router.replace("/albums");
              } catch (error) {
                // @hiaaryan: Without this the button stays disabled and setup cannot be retried.
                log(`Setup failed: ${error}`, "error");
              } finally {
                setIsLoading(false);
              }
            }}
          >
            <div className="flex items-center gap-2">
              <AnimatePresence mode="wait">
                <motion.span
                  key={isLoading ? "loading" : "default"}
                  transition={{
                    type: "spring",
                    duration: 0.5,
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
                  <HugeiconsIcon
                    icon={isLoading ? Loading03Icon : FolderMusicIcon}
                    className={cn("size-4", isLoading && "animate-spin")}
                  />
                </motion.span>
              </AnimatePresence>
              <span>Select Library Folder</span>
            </div>
          </Button>
        </div>
      </div>
      <AnimatePresence>
        {isLoading && (
          <motion.div
            {...BLUR_SWAP}
            className="absolute bottom-6 left-8 flex w-64 items-center gap-4 text-xs"
          >
            <span className="text-nowrap opacity-50">
              Synchronizing Library
            </span>
            <Progress className="w-full" value={progress} max={100} />
          </motion.div>
        )}
      </AnimatePresence>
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
