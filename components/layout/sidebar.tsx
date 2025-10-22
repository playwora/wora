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
} from "@hugeicons-pro/core-twotone-rounded";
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
      inactive: Settings02Icon,
      active: Settings02SolidIcon,
    },
    label: "Settings",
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
    <div className="fixed min-w-24 h-full flex flex-col items-center gap-16 justify-center">
      <Image
        className="rounded-full"
        src="/user.jpeg"
        alt="Logo"
        width={32}
        height={32}
      />
      <div className="w-full rounded-3xl py-8 flex flex-col gap-10 items-center backdrop-blur-sm">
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
                  className="size-5"
                />
              </Link>
            </TooltipTrigger>
            <TooltipContent side="right" sideOffset={20}>
              <p>{page.label}</p>
            </TooltipContent>
          </Tooltip>
        ))}
      </div>
      <Image
        className="rounded-full"
        src="/user.jpeg"
        alt="Logo"
        width={32}
        height={32}
      />
    </div>
  );
}

export { Sidebar };
