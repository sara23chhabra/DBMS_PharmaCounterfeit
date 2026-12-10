import * as T from "@radix-ui/react-tabs";
import { motion } from "framer-motion";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Tabs with a sliding underline. Controlled, so the parent can keep the tab in the URL. */
export function Tabs({
  value, onValueChange, items, children, id, tone = "dark", className,
}: {
  value: string; onValueChange: (v: string) => void; items: { value: string; label: ReactNode }[]; children: ReactNode;
  id: string; tone?: "dark" | "light"; className?: string;
}) {
  return (
    <T.Root value={value} onValueChange={onValueChange} className={className}>
      <T.List className={cn("relative flex gap-1 border-b", tone === "dark" ? "border-cadet-light" : "border-tan")}>
        {items.map((it) => (
          <T.Trigger key={it.value} value={it.value}
            className={cn(
              "relative px-3 pb-2.5 pt-1 text-sm font-semibold transition-colors",
              tone === "dark" ? "text-slate-light hover:text-tan data-[state=active]:text-tan" : "text-slate hover:text-cadet data-[state=active]:text-cadet",
            )}>
            {it.label}
            {value === it.value && (
              <motion.span layoutId={`tab-${id}`} className={cn("absolute inset-x-1 -bottom-px h-[3px] rounded-full", tone === "dark" ? "bg-tan" : "bg-coffee")} />
            )}
          </T.Trigger>
        ))}
      </T.List>
      {children}
    </T.Root>
  );
}
export const TabPanel = ({ value, children, className }: { value: string; children: ReactNode; className?: string }) => (
  <T.Content value={value} className={cn("pt-4 focus-visible:outline-none", className)}>{children}</T.Content>
);
