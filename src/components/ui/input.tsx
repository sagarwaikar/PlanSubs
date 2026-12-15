import * as React from "react";
import { cn } from "@/lib/utils";

export type InputProps = React.InputHTMLAttributes<HTMLInputElement>;

const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, type, ...props }, ref) => {
    return (
      <input
        type={type}
        className={cn(
          "flex h-11 sm:h-10 w-full rounded-lg border border-[var(--waikora-border,#EAE5EF)] bg-white px-3 py-1 text-sm text-[var(--foreground,#18121F)] shadow-none transition-colors file:border-0 file:bg-transparent file:text-sm file:font-medium placeholder:text-[#6E6578] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-accent,#A855F7)]/30 focus-visible:border-[var(--brand-accent,#A855F7)] disabled:cursor-not-allowed disabled:opacity-50",
          className
        )}
        ref={ref}
        {...props}
      />
    );
  }
);
Input.displayName = "Input";

export { Input };
