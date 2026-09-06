"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** Hands over to `/albums`; `replace` so it doesn't trap back navigation. */
export default function Home() {
  const router = useRouter();

  useEffect(() => {
    router.replace("/albums");
  }, [router]);

  return null;
}
