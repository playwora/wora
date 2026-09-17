"use client";

import { listen } from "@tauri-apps/api/event";
import { useEffect, useLayoutEffect, useRef } from "react";

// @hiaaryan: Subscribing is async, so an unmount can land before the listener exists — hence
// the flag as well as the unsubscribe. Every caller needs both, so none of them writes it.
export function useTauriEvent<T>(event: string, handler: (payload: T) => void) {
  // @hiaaryan: The listener binds once; a handler rebuilt each render must not resubscribe.
  const latest = useRef(handler);

  useLayoutEffect(() => {
    latest.current = handler;
  });

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let cancelled = false;

    (async () => {
      const stop = await listen<T>(event, (message) =>
        latest.current(message.payload),
      );

      if (cancelled) stop();
      else unlisten = stop;
    })();

    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [event]);
}
