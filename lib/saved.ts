"use client";

import { useMemo, useSyncExternalStore } from "react";

// @hiaaryan: A value kept in local storage: a hook that follows it, a function to set it and
// one to read it. A store, not state: the page is prebuilt with nothing saved.
export function saved<T>(key: string, fallback: T) {
  const listeners = new Set<() => void>();
  const parsed = (raw: string | null) =>
    raw ? (JSON.parse(raw) as T) : fallback;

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

    return useMemo(() => parsed(raw), [raw]);
  }

  function save(value: T) {
    localStorage.setItem(key, JSON.stringify(value));
    listeners.forEach((listener) => listener());
  }

  return [useSaved, save, () => parsed(localStorage.getItem(key))] as const;
}
