"use client";

import { Progress as ProgressBase } from "@base-ui/react/progress";
import type * as React from "react";

import { cn } from "@/lib/utils";

function Progress({
  className,
  value,
  ...props
}: React.ComponentProps<typeof ProgressBase.Root> & {
  value: number;
  max: number;
}) {
  return (
    <ProgressBase.Root className={cn(className)} value={value} {...props}>
      <ProgressBase.Track className="h-1.5 w-full grow origin-center overflow-hidden rounded-full bg-foreground/10 will-change-transform">
        <ProgressBase.Indicator className="wora-ts absolute h-full w-auto rounded-full bg-foreground duration-500! ease-in-out!" />
      </ProgressBase.Track>
    </ProgressBase.Root>
  );
}

export { Progress };
