"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { useTauriEvent } from "@/lib/events";
import { log } from "@/lib/logger";

// @hiaaryan: Loads once per `key`, and again when a scan finds the library changed. Stale replies
// drop.
export function useLoad<T>(key: string | number, load: () => Promise<T>) {
  const [data, setData] = useState<T>();
  const [revision, setRevision] = useState(0);

  useTauriEvent("library-change", () => setRevision((count) => count + 1));

  // @hiaaryan: The loader closes over props, so it is read fresh instead of being keyed on.
  const latest = useRef(load);

  useLayoutEffect(() => {
    latest.current = load;
  });

  useEffect(() => {
    let cancelled = false;

    (async () => {
      try {
        const value = await latest.current();
        if (!cancelled) setData(value);
      } catch (error) {
        // @hiaaryan: The page keeps its empty state; without this the query rejects unhandled.
        log(`Load failed: ${error}`, "error");
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [key, revision]);

  return data;
}
