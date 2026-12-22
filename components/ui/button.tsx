import { useRender } from "@base-ui/react/use-render";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex w-fit shrink-0 cursor-pointer items-center justify-center gap-2 rounded-[var(--radius)] border-b-2 border-foreground/5 px-4 py-2 text-xs font-medium whitespace-nowrap transition-[background-color,border-color,box-shadow,color,opacity,scale] outline-none active:scale-98 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default:
          "bg-foreground/10 text-foreground shadow-xs hover:bg-foreground/15",
        outline: "border border-foreground/10 shadow-xs hover:bg-foreground/5",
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
  // @hiaaryan: Base UI's `asChild` equivalent: props merge into the element passed to `render`.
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
