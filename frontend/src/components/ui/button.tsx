import * as React from "react";
import { Slot } from "radix-ui";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

/**
 * Кнопка SKOS (shadcn/ui-паттерн, адаптированный под Modernist):
 * без скруглений, текст по левому краю, иконка — справа (justify-between).
 */
export const buttonVariants = cva(
  "inline-flex items-center gap-4 font-semibold whitespace-nowrap transition-colors duration-200 select-none disabled:pointer-events-none disabled:opacity-45 aria-disabled:pointer-events-none aria-disabled:opacity-45 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        primary: "bg-accent text-bg hover:bg-accent-600 active:bg-accent-700",
        secondary:
          "border border-divider bg-transparent text-ink hover:bg-ink/[0.06] active:bg-ink/[0.12]",
        inverse: "border border-bg bg-transparent text-bg hover:bg-bg hover:text-accent",
        ghost: "bg-transparent text-ink hover:bg-ink/[0.06]",
        link: "h-auto px-0 text-ink underline underline-offset-4 decoration-1 hover:text-accent",
      },
      size: {
        sm: "h-10 px-3 text-[13px]",
        md: "h-[52px] px-[18px] text-sm",
        lg: "h-14 px-5 text-[15px]",
        icon: "size-11 justify-center p-0",
        iconLg: "size-14 justify-center p-0",
      },
      align: {
        between: "justify-between",
        start: "justify-start",
        center: "justify-center",
      },
    },
    defaultVariants: { variant: "primary", size: "md", align: "between" },
  },
);

export interface ButtonProps extends React.ComponentProps<"button">, VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

export function Button({ className, variant, size, align, asChild = false, type, ...props }: ButtonProps) {
  const Comp = asChild ? Slot.Root : "button";
  return (
    <Comp
      data-slot="button"
      className={cn(buttonVariants({ variant, size, align }), className)}
      {...(asChild ? {} : { type: type ?? "button" })}
      {...props}
    />
  );
}
