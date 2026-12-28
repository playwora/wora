import { convertFileSrc } from "@tauri-apps/api/core";
import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

// @hiaaryan: A cover's path as an address the web view can load, or the placeholder without one.
export const artSrc = (cover?: string | null) =>
  cover ? convertFileSrc(cover) : "/album.png";

export const convertTime = (seconds: number | null | undefined) => {
  if (!seconds) return "--:--";

  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const secs = Math.floor(seconds % 60)
    .toString()
    .padStart(2, "0");

  if (hours > 0) {
    return `${hours}:${minutes.toString().padStart(2, "0")}:${secs}`;
  }
  return `${minutes}:${secs}`;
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
