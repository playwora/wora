"use client";

import { arch, platform, version } from "@tauri-apps/plugin-os";
import { useSyncExternalStore } from "react";

// @hiaaryan: The systems as they write their own names; any other goes by the plugin's word.
const SYSTEMS: Record<string, string> = {
  macos: "macOS",
  windows: "Windows",
  linux: "Linux",
};

// @hiaaryan: Asked in the window only, and once: there is no system while the page is built,
// and the one a window runs on does not change under it.
const never = () => () => {};
const system = () =>
  `${SYSTEMS[platform()] ?? platform()} ${version()} · ${arch()}`;
const unknown = () => "";

// @hiaaryan: What wora is running on, as a line: its system, that system's version, its chip.
export const useSystem = () => useSyncExternalStore(never, system, unknown);
