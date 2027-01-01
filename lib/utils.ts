import { convertFileSrc } from "@tauri-apps/api/core";
import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

// @hiaaryan: A cover's path as an address the web view can load, or the placeholder without one.
export const artSrc = (cover?: string | null) =>
  cover ? convertFileSrc(cover) : "/album.png";

// @hiaaryan: The last name in a path, whichever way the system's slashes lean.
export const basename = (path: string) => path.split(/[\\/]/).findLast(Boolean);

export const convertTime = (seconds: number | null | undefined) => {
  if (!seconds) return "--:--";

  const parts = [seconds / 3600, (seconds % 3600) / 60, seconds % 60];
  const [hours, minutes, secs] = parts.map((part) => Math.floor(part));
  const pad = (part: number) => `${part}`.padStart(2, "0");

  return `${hours ? `${hours}:${pad(minutes)}` : minutes}:${pad(secs)}`;
};

// @hiaaryan: The layout owns the scroll container, so a windowed list finds it by looking up.
export function scrollParent(node: HTMLElement | null) {
  for (
    let element = node?.parentElement;
    element;
    element = element.parentElement
  ) {
    const overflow = getComputedStyle(element).overflowY;
    if (overflow === "auto" || overflow === "scroll") return element;
  }

  return null;
}

// @hiaaryan: What a file's format is called wherever it is named.
export const quality = (file: { hi_res: boolean; lossless: boolean }) =>
  file.hi_res ? "Hi-Res Lossless" : file.lossless ? "Lossless" : "Lossy";
