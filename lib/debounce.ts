"use client";

import { useEffect, useState } from "react";

// @hiaaryan: Holds a value still until typing pauses, so a keystroke is not a database query.
export function useDebounced<T>(value: T, delay: number) {
  const [settled, setSettled] = useState(value);

  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delay);

    return () => clearTimeout(timer);
  }, [value, delay]);

  return settled;
}
