import * as D from "@radix-ui/react-dialog";
import { AnimatePresence, motion } from "framer-motion";
import { X } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Right-side slide-over drawer (Radix dialog, spring motion). */
export function Sheet({
  open, onOpenChange, title, subtitle, children, width = 480, tone = "dark", modal = true,
}: {
  open: boolean; onOpenChange: (v: boolean) => void; title: ReactNode; subtitle?: ReactNode; children: ReactNode;
  width?: number; tone?: "dark" | "light"; modal?: boolean;
}) {
  return (
    <D.Root open={open} onOpenChange={onOpenChange} modal={modal}>
      <AnimatePresence>
        {open && (
          <D.Portal forceMount>
            {modal && (
              <D.Overlay asChild forceMount>
                <motion.div className="fixed inset-0 z-40 bg-ink/50" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} />
              </D.Overlay>
            )}
            <D.Content asChild forceMount aria-describedby={undefined}
              onInteractOutside={(e) => { if (!modal) e.preventDefault(); }}>
              <motion.aside
                className={cn(
                  "fixed right-0 top-[var(--topbar-h)] z-50 flex h-[calc(100vh-var(--topbar-h))] max-w-full flex-col border-l shadow-plate",
                  tone === "dark" ? "border-cadet-light bg-cadet text-slate-mist" : "border-tan bg-parchment text-cadet",
                )}
                style={{ width }}
                initial={{ x: width + 40 }} animate={{ x: 0 }} exit={{ x: width + 40 }}
                transition={{ type: "spring", stiffness: 320, damping: 34 }}>
                <header className={cn("flex items-start gap-3 border-b px-5 py-4", tone === "dark" ? "border-cadet-light" : "border-tan")}>
                  <div className="min-w-0 flex-1">
                    <D.Title className={cn("display text-[22px] leading-tight", tone === "dark" ? "text-tan" : "text-cadet")}>{title}</D.Title>
                    {subtitle && <div className="mt-1 text-[13px] text-slate-light">{subtitle}</div>}
                  </div>
                  <D.Close className="rounded-md p-1.5 text-slate-light hover:bg-cadet-light/50 hover:text-tan" aria-label="Close">
                    <X className="h-5 w-5" />
                  </D.Close>
                </header>
                <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
              </motion.aside>
            </D.Content>
          </D.Portal>
        )}
      </AnimatePresence>
    </D.Root>
  );
}

/** Centered confirmation dialog. */
export function ConfirmDialog({
  open, onOpenChange, title, children, confirmLabel, onConfirm, busy,
}: { open: boolean; onOpenChange: (v: boolean) => void; title: string; children: ReactNode; confirmLabel: string; onConfirm: () => void; busy?: boolean }) {
  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-[60] bg-ink/60" />
        <D.Content aria-describedby={undefined} className="fixed left-1/2 top-1/2 z-[61] w-[min(440px,92vw)] -translate-x-1/2 -translate-y-1/2 rounded-xl2 border border-brick bg-cadet p-6 shadow-plate">
          <D.Title className="display text-2xl text-tan">{title}</D.Title>
          <div className="mt-3 text-sm text-slate-mist">{children}</div>
          <div className="mt-6 flex justify-end gap-2">
            <D.Close className="h-10 rounded-lg px-4 text-sm font-semibold text-slate-light hover:text-tan">Cancel</D.Close>
            <button onClick={onConfirm} disabled={busy}
              className="h-10 rounded-lg border border-brick bg-mortuum px-4 text-sm font-semibold text-parchment hover:bg-brick disabled:opacity-50">
              {busy ? "Working..." : confirmLabel}
            </button>
          </div>
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}
