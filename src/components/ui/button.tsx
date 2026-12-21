import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center whitespace-nowrap rounded-lg text-sm font-medium transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-accent,#A855F7)]/40 focus-visible:ring-offset-1 disabled:pointer-events-none disabled:opacity-50 cursor-pointer active:scale-[0.97]",
  {
    variants: {
      variant: {
        default:
          "bg-[var(--brand-primary,#581C87)] text-[var(--brand-primary-fg,#ffffff)] hover:bg-[var(--brand-primary-hover,#3B0764)] shadow-sm",
        destructive: "bg-rose-600 text-white hover:bg-rose-700 shadow-sm",
        outline:
          "border border-[var(--memsubs-border,#EAE5EF)] bg-white hover:bg-[var(--brand-soft,#FAF7FC)] text-[var(--foreground,#18121F)]",
        secondary:
          "bg-[var(--brand-soft,#F3EFF7)] text-[var(--brand-primary,#581C87)] hover:bg-[var(--brand-soft-border,#EAE5EF)]",
        ghost:
          "hover:bg-[var(--brand-soft,#F3EFF7)] text-[var(--memsubs-muted,#5F5768)] hover:text-[var(--foreground,#18121F)] shadow-none active:scale-100",
        link: "text-[var(--brand-primary,#581C87)] underline-offset-4 hover:underline shadow-none",
        whatsapp: "bg-[#25D366] text-white hover:bg-[#20ba5a] shadow-[#25D366]/20 font-semibold",
      },
      size: {
        default: "h-11 sm:h-10 px-4 py-2",
        sm: "h-10 sm:h-8 rounded-md px-3 text-xs",
        lg: "h-11 rounded-lg px-6 text-base",
        icon: "h-11 w-11 sm:h-9 sm:w-9 p-0",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, ...props }, ref) => {
    return (
      <button
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        {...props}
      />
    );
  }
);
Button.displayName = "Button";

export { Button, buttonVariants };
