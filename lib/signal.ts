"use client";

import { useSyncExternalStore } from "react";

import { commands, type Signal } from "@/bindings";

let signal: Signal | null = null;
let timer: ReturnType<typeof setInterval> | undefined;
const listeners = new Set<() => void>();

// @hiaaryan: The same answer twice keeps the same object, so nothing re-renders.
async function read() {
  const answer = await commands.signal();
  const next = answer.status === "ok" ? answer.data : null;
  if (JSON.stringify(signal) === JSON.stringify(next)) return;

  signal = next;
  listeners.forEach((listener) => listener());
}

// @hiaaryan: One poll a window, however many read it, and none while nothing does.
function subscribe(listener: () => void) {
  listeners.add(listener);
  if (listeners.size === 1) timer = setInterval(read, 1000);
  void read();

  return () => {
    listeners.delete(listener);
    if (!listeners.size) clearInterval(timer);
  };
}

// @hiaaryan: What the sound passes through now, asked each second: any window may change it,
// and so may the device.
export const useSignal = () =>
  useSyncExternalStore(
    subscribe,
    () => signal,
    () => null,
  );
