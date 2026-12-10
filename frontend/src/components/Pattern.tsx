import { motion, useMotionValue, useReducedMotion, useSpring } from "framer-motion";
import { useEffect, type CSSProperties } from "react";
import patternA from "@/assets/patterns/pattern-a.webp";
import patternB from "@/assets/patterns/pattern-b.webp";
import { cn } from "@/lib/utils";

// The tiled maze patterns as decorative layers. They are cropped with hard
// edges, kept at low opacity, and drift a few pixels with the cursor.
// Pattern A is the default accent; Pattern B is only used in danger states.

const pointer = { x: 0, y: 0 };
let listeners = 0;
const subs = new Set<() => void>();
function onMove(e: PointerEvent) {
  pointer.x = e.clientX / window.innerWidth - 0.5;
  pointer.y = e.clientY / window.innerHeight - 0.5;
  subs.forEach((f) => f());
}

export function Pattern({
  variant = "A", className, style, opacity = 0.18, tone = "dark", drift = 8, show = true,
}: {
  variant?: "A" | "B"; className?: string; style?: CSSProperties; opacity?: number; tone?: "dark" | "light"; drift?: number; show?: boolean;
}) {
  const reduce = useReducedMotion();
  const x = useSpring(useMotionValue(0), { stiffness: 40, damping: 18 });
  const y = useSpring(useMotionValue(0), { stiffness: 40, damping: 18 });
  useEffect(() => {
    if (reduce) return;
    const f = () => { x.set(pointer.x * -drift); y.set(pointer.y * -drift); };
    subs.add(f);
    if (listeners++ === 0) window.addEventListener("pointermove", onMove, { passive: true });
    return () => {
      subs.delete(f);
      if (--listeners === 0) window.removeEventListener("pointermove", onMove);
    };
  }, [reduce, drift, x, y]);

  // On the light Verify page the dark tiles are inverted and tinted warm, then multiplied in.
  const light: CSSProperties = tone === "light" ? { filter: "invert(1) sepia(0.6) saturate(0.8) hue-rotate(-10deg)", mixBlendMode: "multiply" } : {};
  return (
    <motion.div aria-hidden className={cn("pointer-events-none absolute overflow-hidden", className)} style={style}
      initial={false} animate={{ opacity: show ? opacity : 0 }} transition={{ duration: 0.8 }}>
      <motion.div className="absolute -inset-6" style={{
        x, y,
        backgroundImage: `url(${variant === "A" ? patternA : patternB})`,
        backgroundSize: "auto 100%",
        backgroundRepeat: "repeat-x",
        ...light,
      }} />
    </motion.div>
  );
}
