import { memo, useMemo } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { C } from "@/theme/tokens";
import { seeded } from "@/lib/utils";
import { P, type V3 } from "./stickers/iso";

// A low-poly wireframe cube, after the glowing-cube reference. Facets are
// seeded from the block hash, so every block has its own stable pattern.

export type CubeState = "DEFAULT" | "SEALED" | "PENDING_SYNC" | "MYSQL_ONLY" | "INTEGRITY_FAILED";

const A = 3; // half side in world units
const V = {
  t0: [-A, -A, A], t1: [A, -A, A], t2: [A, A, A], t3: [-A, A, A],
  b1: [A, -A, -A], b2: [A, A, -A], b3: [-A, A, -A], b0: [-A, -A, -A],
} satisfies Record<string, V3>;
type K = keyof typeof V;
const VISIBLE: [K, K][] = [
  ["t0", "t1"], ["t1", "t2"], ["t2", "t3"], ["t3", "t0"],
  ["t1", "b1"], ["t2", "b2"], ["t3", "b3"], ["b1", "b2"], ["b2", "b3"],
];
const HIDDEN: [K, K][] = [["t0", "b0"], ["b0", "b1"], ["b0", "b3"]];
// The three visible faces as corner lists: top, front-left (y = +A), front-right (x = +A)
const FACES: { id: "top" | "left" | "right"; corners: K[]; push: [number, number] }[] = [
  { id: "top", corners: ["t0", "t1", "t2", "t3"], push: [0, -3] },
  { id: "left", corners: ["t3", "t2", "b2", "b3"], push: [-3, 2] },
  { id: "right", corners: ["t1", "t2", "b2", "b1"], push: [3, 2] },
];

const STYLE: Record<CubeState, { stroke: string; fill: string; dot: string; glow?: string; dash?: string; opacity: number }> = {
  DEFAULT: { stroke: C.slateLight, fill: C.slateLight, dot: C.slateMist, opacity: 1 },
  SEALED: { stroke: C.tan, fill: C.tan, dot: C.tanLight, glow: C.tan, opacity: 1 },
  PENDING_SYNC: { stroke: C.ochre, fill: C.ochre, dot: C.tan, opacity: 1 },
  MYSQL_ONLY: { stroke: C.slate, fill: C.slate, dot: C.slate, dash: "3 3", opacity: 0.55 },
  INTEGRITY_FAILED: { stroke: C.brick, fill: C.brick, dot: "#d9777d", glow: C.brick, opacity: 1 },
};

function lerp3(a: V3, b: V3, t: number): V3 {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function buildFacets(seed: string) {
  const rnd = seeded(seed || "block");
  return FACES.map((f) => {
    const [c0, c1, c2, c3] = f.corners.map((k) => V[k] as V3);
    const inner: V3[] = [];
    for (let i = 0; i < 5; i++) {
      const u = 0.15 + rnd() * 0.7;
      const v = 0.15 + rnd() * 0.7;
      inner.push(lerp3(lerp3(c0, c1, u), lerp3(c3, c2, u), v));
    }
    const corners = [c0, c1, c2, c3];
    const pts2 = inner.map(P);
    const cpts = corners.map(P);
    const lines: [number, number, number, number][] = [];
    const tris: string[] = [];
    inner.forEach((_, i) => {
      const p = pts2[i];
      const near = cpts
        .map((c, j) => ({ j, d: Math.hypot(c[0] - p[0], c[1] - p[1]) }))
        .sort((a, b) => a.d - b.d)
        .slice(0, 2);
      near.forEach(({ j }) => lines.push([p[0], p[1], cpts[j][0], cpts[j][1]]));
      const q = pts2[(i + 1) % inner.length];
      lines.push([p[0], p[1], q[0], q[1]]);
      if (i % 2 === 0) tris.push([p, q, cpts[near[0].j]].map((x) => x.join(",")).join(" "));
    });
    return { id: f.id, push: f.push, lines, tris, dots: pts2 };
  });
}

export const WireCube = memo(function WireCube({
  state = "DEFAULT", seed = "", size = 96, assemble = false, className,
}: { state?: CubeState; seed?: string; size?: number; assemble?: boolean; className?: string }) {
  const reduce = useReducedMotion();
  const facets = useMemo(() => buildFacets(seed), [seed]);
  const s = STYLE[state];
  const failed = state === "INTEGRITY_FAILED";
  const anim = assemble && !reduce;
  const draw = (i: number) =>
    anim
      ? { initial: { pathLength: 0, opacity: 0 }, animate: { pathLength: 1, opacity: 1 }, transition: { duration: 0.45, delay: i * 0.05 } }
      : { initial: false as const };

  return (
    <svg viewBox="-38 -42 76 84" width={size} height={size * (84 / 76)} className={className} aria-hidden
      style={{
        overflow: "visible",
        opacity: s.opacity,
        filter: s.glow ? `drop-shadow(0 0 6px ${s.glow})` : undefined,
      }}>
      {HIDDEN.map(([a, b]) => {
        const [x1, y1] = P(V[a] as V3);
        const [x2, y2] = P(V[b] as V3);
        return <line key={a + b} x1={x1} y1={y1} x2={x2} y2={y2} stroke={s.stroke} strokeWidth={0.6} opacity={0.3} strokeDasharray="2 2" />;
      })}
      {facets.map((f, fi) => (
        <motion.g key={f.id}
          animate={failed ? { x: f.push[0], y: f.push[1] } : { x: 0, y: 0 }}
          transition={{ type: "spring", stiffness: 260, damping: 14 }}>
          {f.tris.map((t, i) => (
            <motion.polygon key={i} points={t} fill={s.fill} stroke="none"
              initial={anim ? { opacity: 0 } : false} animate={{ opacity: state === "MYSQL_ONLY" ? 0.05 : 0.16 }}
              transition={{ delay: anim ? 0.5 + i * 0.05 : 0 }} />
          ))}
          {f.lines.map(([x1, y1, x2, y2], i) => (
            <motion.line key={i} x1={x1} y1={y1} x2={x2} y2={y2} stroke={s.stroke} strokeWidth={0.55} opacity={0.65}
              strokeDasharray={s.dash} {...draw(fi * 3 + i * 0.3)} />
          ))}
          {f.dots.map(([x, y], i) => (
            <motion.circle key={i} cx={x} cy={y} r={1.1} fill={s.dot}
              initial={anim ? { scale: 0 } : false} animate={{ scale: 1 }} transition={{ delay: anim ? 0.6 + i * 0.06 : 0 }} />
          ))}
        </motion.g>
      ))}
      {VISIBLE.map(([a, b], i) => {
        const [x1, y1] = P(V[a] as V3);
        const [x2, y2] = P(V[b] as V3);
        return <motion.line key={a + b} x1={x1} y1={y1} x2={x2} y2={y2} stroke={s.stroke} strokeWidth={1.5}
          strokeLinecap="round" strokeDasharray={s.dash} {...draw(i)} />;
      })}
      {(Object.keys(V) as K[]).filter((k) => k !== "b0").map((k) => {
        const [x, y] = P(V[k] as V3);
        return <circle key={k} cx={x} cy={y} r={1.8} fill={s.dot} />;
      })}
      {failed && (
        <motion.polyline points="-14,-20 -6,-8 -11,0 -2,9 -7,20" fill="none" stroke={C.parchment} strokeWidth={1.4}
          initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.35 }} />
      )}
      {state === "PENDING_SYNC" && <circle r={30} fill="none" stroke={C.ochre} strokeWidth={0.6} className="breathe" />}
    </svg>
  );
});
