"use client";

import { useEffect, useMemo, useSyncExternalStore } from "react";

import { commands } from "@/bindings";

// @hiaaryan: `device` is null for whichever one the system is using.
export interface OutputChoice {
  device: string | null;
  exclusive: boolean;
}

// @hiaaryan: Not in the database: a device id only means something on the machine it was read on.
const KEY = "wora:output";

const SYSTEM: OutputChoice = { device: null, exclusive: false };

const listeners = new Set<() => void>();

const subscribe = (listener: () => void) => {
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
};

export function chooseOutput(choice: OutputChoice) {
  localStorage.setItem(KEY, JSON.stringify(choice));
  listeners.forEach((listener) => listener());
}

// @hiaaryan: A store, not state: the page is prebuilt with nothing saved, and React swaps the value
// in.
export function useOutput() {
  const saved = useSyncExternalStore(
    subscribe,
    () => localStorage.getItem(KEY),
    () => null,
  );

  const choice = useMemo(
    () => (saved ? (JSON.parse(saved) as OutputChoice) : SYSTEM),
    [saved],
  );

  // @hiaaryan: The backend starts on the system's device, so it is told only of a choice actually
  // made.
  useEffect(() => {
    if (choice !== SYSTEM)
      void commands.output(choice.device, choice.exclusive);
  }, [choice]);

  return choice;
}
