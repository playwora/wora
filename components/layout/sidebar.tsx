"use client";

import {
  Home01Icon,
  MusicNoteSquare01Icon,
  Playlist02Icon,
  SearchVisualIcon,
  Vynil03Icon,
} from "@hugeicons-pro/core-bulk-rounded";
import { HugeiconsIcon } from "@hugeicons/react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { openSearch } from "@/components/layout/search";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

type Page = {
  icon: typeof MusicNoteSquare01Icon;
  label: string;
  href?: string;
  action?: () => void;
};

const pages: Page[] = [
  {
    icon: Home01Icon,
    label: "Home",
    href: "/home",
  },
  {
    icon: MusicNoteSquare01Icon,
    label: "Albums",
    href: "/albums",
  },
  // @hiaaryan: A dialog, not a page, so this one acts rather than navigates.
  {
    icon: SearchVisualIcon,
    label: "Search",
    action: openSearch,
  },
  {
    icon: Playlist02Icon,
    label: "Playlists",
    href: "/playlists",
  },
  {
    icon: Vynil03Icon,
    label: "Songs",
    href: "/songs",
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
            <TooltipTrigger
              render={
                page.href ? (
                  <Link href={page.href}>
                    <HugeiconsIcon
                      icon={page.icon}
                      className={cn(
                        current !== page.href && "opacity-50",
                        "size-5",
                      )}
                    />
                  </Link>
                ) : (
                  <button
                    type="button"
                    onClick={page.action}
                    className="cursor-pointer"
                  >
                    <HugeiconsIcon
                      icon={page.icon}
                      className="size-5 opacity-50"
                    />
                  </button>
                )
              }
            />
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
