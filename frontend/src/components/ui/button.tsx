import { forwardRef, type ButtonHTMLAttributes } from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

const button = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg font-semibold transition-[background,color,transform,box-shadow] duration-150 active:translate-y-px disabled:cursor-not-allowed disabled:opacity-50",
  {
    variants: {
      variant: {
        primary: "bg-tan text-cadet hover:bg-tan-light shadow-plate-sm",
        secondary: "bg-coffee text-tan-light border border-coffee-light hover:bg-coffee-light",
        ghost: "text-tan hover:bg-cadet-light/60",
        outline: "border border-slate text-slate-mist hover:border-tan hover:text-tan",
        danger: "bg-mortuum text-parchment border border-brick hover:bg-brick shadow-plate-sm",
        light: "bg-cadet text-parchment hover:bg-cadet-light shadow-plate-sm",
        link: "text-tan underline-offset-4 hover:underline px-0",
      },
      size: { sm: "h-8 px-3 text-[13px]", md: "h-10 px-4 text-sm", lg: "h-12 px-6 text-[15px]" },
    },
    defaultVariants: { variant: "primary", size: "md" },
  },
);

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof button> {
  asChild?: boolean;
  busy?: boolean;
}
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(({ className, variant, size, asChild, busy, children, disabled, ...p }, ref) => {
  const Comp = asChild ? Slot : "button";
  return (
    <Comp ref={ref} className={cn(button({ variant, size }), className)} disabled={disabled || busy} aria-busy={busy || undefined} {...p}>
      {asChild ? children : (<>{busy && <Loader2 className="h-4 w-4 spin" aria-hidden />}{children}</>)}
    </Comp>
  );
});
Button.displayName = "Button";
