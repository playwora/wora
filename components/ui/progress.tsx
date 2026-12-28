"use client";

import { Progress as ProgressBase } from "@base-ui/react/progress";

export function Progress(
  props: React.ComponentProps<typeof ProgressBase.Root>,
) {
  return (
    <ProgressBase.Root {...props}>
      <ProgressBase.Track className="h-1.5 w-full overflow-hidden rounded-full bg-foreground/10 will-change-transform">
        <ProgressBase.Indicator className="wora-ts absolute rounded-full bg-foreground ease-in-out!" />
      </ProgressBase.Track>
    </ProgressBase.Root>
  );
}
