"use client";

import { useEffect, useState } from "react";

import { commands, type Signal } from "@/bindings";

// @hiaaryan: What the sound passes through now, asked each second: any window may change it,
// and so may the device. The same answer twice is the same object, so nothing re-renders.
export function useSignal() {
  const [signal, setSignal] = useState<Signal | null>(null);

  useEffect(() => {
    const read = async () => {
      const answer = await commands.signal();
      const next = answer.status === "ok" ? answer.data : null;

      setSignal((last) =>
        JSON.stringify(last) === JSON.stringify(next) ? last : next,
      );
    };

    void read();
    const timer = setInterval(read, 1000);

    return () => clearInterval(timer);
  }, []);

  return signal;
}
