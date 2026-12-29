"use client";

import { Switch as Base } from "@base-ui/react/switch";

import { cn } from "@/lib/utils";

// @hiaaryan: On or off, the same wherever one is shown.
export function Switch({
  className,
  ...props
}: React.ComponentProps<typeof Base.Root>) {
  return (
    <Base.Root
      className={cn(
        "flex h-4 w-7 shrink-0 cursor-pointer rounded-full bg-foreground/15 p-0.5 transition-colors duration-300 ease-out data-checked:bg-foreground",
        className,
      )}
      {...props}
    >
      <Base.Thumb className="size-3 rounded-full bg-foreground transition-[translate,background-color] duration-300 ease-out data-checked:translate-x-3 data-checked:bg-background" />
    </Base.Root>
  );
}
