import { cn } from "@/lib/utils";

export function Button({
  className,
  ...props
}: React.ComponentProps<"button">) {
  return (
    <button
      className={cn(
        "inline-flex w-fit shrink-0 cursor-pointer items-center justify-center gap-2 rounded-(--radius) border-b-2 border-foreground/5 bg-foreground/10 px-4 py-2 text-xs font-medium whitespace-nowrap shadow-xs transition-[background-color,border-color,box-shadow,color,opacity,scale] outline-none hover:bg-foreground/15 active:scale-98 disabled:pointer-events-none disabled:opacity-50",
        className,
      )}
      {...props}
    />
  );
}
