"use client";

import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { HugeiconsIcon } from "@hugeicons/react";
import {
  Home01Icon,
  MusicNoteSquare01Icon,
  Playlist02Icon,
  SearchVisualIcon,
  Settings02Icon,
  Vynil03Icon,
} from "@hugeicons-pro/core-stroke-rounded";
import { usePathname } from "next/navigation";
import {
  Home01Icon as Home01SolidIcon,
  SearchVisualIcon as SearchVisualSolidIcon,
  Playlist02Icon as Playlist02SolidIcon,
  Vynil03Icon as Vynil03SolidIcon,
  MusicNoteSquare01Icon as MusicNoteSquare01SolidIcon,
  Settings02Icon as Settings02SolidIcon,
} from "@hugeicons-pro/core-solid-rounded";
import Link from "next/link";
import Image from "next/image";
import { cn } from "@/lib/utils";

const pages = [
  {
    icon: {
      inactive: Home01Icon,
      active: Home01SolidIcon,
    },
    label: "Home",
    href: "/",
  },
  {
    icon: {
      inactive: SearchVisualIcon,
      active: SearchVisualSolidIcon,
    },
    label: "Search",
    href: "/search",
  },
  {
    icon: {
      inactive: Playlist02Icon,
      active: Playlist02SolidIcon,
    },
    label: "Playlists",
    href: "/playlists",
  },
  {
    icon: {
      inactive: Vynil03Icon,
      active: Vynil03SolidIcon,
    },
    label: "Songs",
    href: "/songs",
  },
  {
    icon: {
      inactive: Vynil03Icon,
      active: Vynil03SolidIcon,
    },
    label: "Setup",
    href: "/setup",
  },
  {
    icon: {
      inactive: MusicNoteSquare01Icon,
      active: MusicNoteSquare01SolidIcon,
    },
    label: "Albums",
    href: "/albums",
  },
];

function Sidebar() {
  const current = usePathname();

  return (
    <div className="flex h-full min-w-24 flex-col items-center justify-center gap-16">
      <Image
        className="rounded-full"
        src="/user.jpeg"
        alt="Logo"
        width={32}
        height={32}
      />
      <div className="flex w-full flex-col items-center gap-10 rounded-3xl py-8 backdrop-blur-sm">
        {pages.map((page) => (
          <Tooltip key={page.label}>
            <TooltipTrigger asChild>
              <Link href={page.href}>
                <HugeiconsIcon
                  icon={
                    current === page.href
                      ? page.icon.active
                      : page.icon.inactive
                  }
                  className={cn(
                    current !== page.href && "opacity-50",
                    "size-5",
                  )}
                />
              </Link>
            </TooltipTrigger>
            <TooltipContent side="right" sideOffset={20}>
              <p>{page.label}</p>
            </TooltipContent>
          </Tooltip>
        ))}
      </div>
    </div>
  );
}

export { Sidebar };
