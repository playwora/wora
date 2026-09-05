import { useRender } from "@base-ui/react/use-render";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex w-fit shrink-0 cursor-pointer items-center justify-center gap-2 rounded-[var(--radius)] border-b-2 border-foreground/5 px-4 py-2 text-xs font-medium whitespace-nowrap transition-all outline-none active:scale-98 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default:
          "bg-foreground/10 text-foreground shadow-xs hover:bg-foreground/15",
        destructive:
          "bg-destructive hover:bg-destructive/90 focus-visible:ring-destructive/20 dark:bg-destructive/60 dark:focus-visible:ring-destructive/40 text-white shadow-xs",
        outline: "border border-foreground/10 shadow-xs hover:bg-foreground/5",
        secondary:
          "bg-secondary text-secondary-foreground hover:bg-secondary/80 shadow-xs",
        ghost:
          "hover:bg-accent hover:text-accent-foreground dark:hover:bg-accent/50",
        link: "text-primary underline-offset-4 hover:underline",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
);

function Button({
  className,
  variant,
  render,
  ...props
}: useRender.ComponentProps<"button"> & VariantProps<typeof buttonVariants>) {
  // Base UI's equivalent of Radix's `asChild`: pass an element to `render` and
  // the button's props are merged into it instead of a `<button>` being emitted.
  return useRender({
    render,
    defaultTagName: "button",
    props: {
      "data-slot": "button",
      className: cn(buttonVariants({ variant, className })),
      ...props,
    },
  });
}

export { Button, buttonVariants };
