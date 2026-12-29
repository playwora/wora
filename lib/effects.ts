"use client";

import { saved } from "@/lib/saved";

const KEY = "wora:lite";

// @hiaaryan: Blur is cheap where the graphics card draws it, and many Linux web views leave
// it to the processor. So it starts off there, as a saved choice like any other.
if (typeof localStorage !== "undefined" && /Linux/.test(navigator.userAgent)) {
  if (localStorage.getItem(KEY) === null) localStorage.setItem(KEY, "true");
}

export const [useLite, setLite] = saved(KEY, false);
