"use client";

import { useMemo, useSyncExternalStore } from "react";

// @hiaaryan: A value kept in local storage, as a hook to read it and a function to set it. A store,
// not state: the page is prebuilt with nothing saved, and React swaps the value in.
export function saved<T>(key: string, fallback: T) {
  const listeners = new Set<() => void>();

  const subscribe = (listener: () => void) => {
    listeners.add(listener);

    return () => {
      listeners.delete(listener);
    };
  };

  function useSaved() {
    const raw = useSyncExternalStore(
      subscribe,
      () => localStorage.getItem(key),
      () => null,
    );

    return useMemo(() => (raw ? (JSON.parse(raw) as T) : fallback), [raw]);
  }

  function save(value: T) {
    localStorage.setItem(key, JSON.stringify(value));
    listeners.forEach((listener) => listener());
  }

  return [useSaved, save] as const;
}
