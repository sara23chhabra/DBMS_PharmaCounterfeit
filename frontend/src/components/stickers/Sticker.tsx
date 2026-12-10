import { memo } from "react";
import { C, ROLE_COLOR } from "@/theme/tokens";
import { Box, Cyl, FaceX, FaceY, P, Roof, Sphere, U, type Shade } from "./iso";

// Isometric stickers for each role and for pack tokens, drawn in SVG on the
// palette. Each sits on a solid disc ("plinth") in its role colour.

export type StickerKind =
  | "SUPPLIER" | "MANUFACTURER" | "DISTRIBUTOR" | "RETAILER" | "CONSUMER"
  | "BLISTER" | "BOTTLE" | "VIAL";

const METAL: Shade = { top: C.parchment, left: C.slateMist, right: C.slateLight };
const WALL: Shade = { top: C.parchment, left: C.tanLight, right: C.tan };
const ROOF: Shade = { top: C.coffeeLight, left: C.coffee, right: C.coffeeDark };
const DARKROOF: Shade = { top: C.slate, left: C.cadetLight, right: C.cadet };
const BELT: Shade = { top: C.cadet, left: C.cadetDeep, right: C.ink };
const CRATE: Shade = { top: C.tan, left: C.ochre, right: C.coffeeLight };

function shade(hex: string, f: number) {
  const n = parseInt(hex.slice(1), 16);
  const ch = (s: number) => Math.max(0, Math.min(255, Math.round(((n >> s) & 255) * f)));
  return `rgb(${ch(16)},${ch(8)},${ch(0)})`;
}

function Supplier() {
  return (
    <g>
      <Cyl c={[-1.4, -0.8]} r={2.1} z={0} h={5.2} top={C.parchment} side={C.slateMist} />
      <Cyl c={[-1.4, -0.8]} r={0.7} z={5.2} h={0.8} top={C.slateMist} side={C.slateLight} />
      <FaceY y={0.6} x0={-2.6} x1={-0.4} z0={2.2} z1={2.6} fill={C.coffeeLight} />
      <Box at={[1.2, -2.6, 0]} size={[0.3, 0.3, 3]} c={METAL} />
      <Box at={[3.0, -2.6, 0]} size={[0.3, 0.3, 3]} c={METAL} />
      <Box at={[1.0, -2.8, 3]} size={[2.6, 3.0, 0.35]} c={METAL} />
      {[0, 1, 2, 3].map((i) => (
        <Box key={i} at={[1.4, 0.2 + i * 0.75, 0]} size={[1.8, 0.75, 3 - (i + 1) * 0.72]} c={CRATE} />
      ))}
    </g>
  );
}

function Manufacturer() {
  return (
    <g>
      <Cyl c={[-2.6, -2.0]} r={0.5} z={3} h={3.4} top={C.coffeeDark} side={C.coffeeLight} />
      <Cyl c={[-1.3, -2.0]} r={0.45} z={3} h={2.6} top={C.coffeeDark} side={C.coffeeLight} />
      <Box at={[-3.4, -2.6, 0]} size={[4.6, 4.4, 3]} c={WALL} />
      <Roof at={[-3.4, -2.6, 3]} size={[4.6, 2.2]} rise={1.3} c={ROOF} />
      <Roof at={[-3.4, -0.4, 3]} size={[4.6, 2.2]} rise={1.3} c={ROOF} />
      {[-3.0, -1.7, -0.4].map((x) => <FaceY key={x} y={1.8} x0={x} x1={x + 0.9} z0={1.1} z1={2.3} fill={C.cadetLight} />)}
      <FaceX x={1.2} y0={-1.6} y1={-0.2} z0={0} z1={1.9} fill={C.coffee} />
      <Box at={[1.8, -2.4, 0]} size={[1.5, 4.8, 1.2]} c={METAL} />
      <Box at={[1.8, -2.4, 1.2]} size={[1.5, 4.8, 0.2]} c={BELT} />
      {[0, 1, 2].map((i) => <Box key={i} at={[2.1, -1.9 + i * 1.5, 1.4]} size={[0.9, 0.8, 0.5]} c={CRATE} />)}
    </g>
  );
}

function Distributor() {
  const wheel = (x: number, y: number) => {
    const [px, py] = P([x, y, 0.35]);
    return <circle cx={px} cy={py} r={0.45 * U} fill={C.ink} />;
  };
  return (
    <g>
      <Box at={[-3.8, -3.2, 0]} size={[5.0, 4.2, 2.5]} c={WALL} />
      <Roof at={[-3.8, -3.2, 2.5]} size={[5.0, 4.2]} rise={1.3} c={DARKROOF} />
      {[-3.4, -2.0, -0.6].map((x) => <FaceY key={x} y={1.0} x0={x} x1={x + 1.0} z0={0} z1={1.6} fill={C.slate} />)}
      <Box at={[2.0, -1.4, 0.35]} size={[1.6, 2.9, 1.8]} c={METAL} />
      <Box at={[2.0, 1.5, 0.35]} size={[1.6, 1.1, 1.25]} c={{ top: C.sage, left: shade(C.sage, 0.85), right: shade(C.sage, 0.7) }} />
      <FaceY y={2.6} x0={2.2} x1={3.4} z0={1.0} z1={1.5} fill={C.cadetLight} />
      {wheel(3.6, -0.8)}
      {wheel(3.6, 1.0)}
      {wheel(3.6, 2.2)}
    </g>
  );
}

function Retailer() {
  const stripes = [-2.8, -1.9, -1.0, -0.1, 0.8];
  return (
    <g>
      <Box at={[-3.0, -2.8, 0]} size={[5.0, 4.6, 3.1]} c={WALL} />
      <Box at={[-3.2, -3.0, 3.1]} size={[5.4, 5.0, 0.4]} c={ROOF} />
      <FaceY y={1.8} x0={-2.6} x1={-0.6} z0={0.4} z1={2.0} fill={C.cadetLight} />
      <FaceY y={1.8} x0={-2.3} x1={-1.9} z0={0.7} z1={1.8} fill={C.slateLight} />
      <FaceY y={1.8} x0={0.0} x1={1.4} z0={0} z1={2.1} fill={C.coffee} />
      {stripes.map((x, i) => {
        const a = P([x, 1.8, 2.5]);
        const b = P([x + 0.9, 1.8, 2.5]);
        const c = P([x + 0.9, 2.9, 1.9]);
        const d = P([x, 2.9, 1.9]);
        return (
          <polygon key={x} points={[a, b, c, d].map((p) => p.join(",")).join(" ")}
            fill={i % 2 ? C.parchment : C.ochre} stroke="rgba(13,19,28,0.5)" strokeWidth={0.5} />
        );
      })}
      <Box at={[-1.4, -0.4, 3.5]} size={[2.6, 0.35, 1.9]} c={{ top: C.parchment, left: C.parchment, right: C.tanLight }} />
      <FaceY y={-0.05} x0={-0.45} x1={0.25} z0={3.85} z1={5.05} fill={C.sage} />
      <FaceY y={-0.05} x0={-0.85} x1={0.65} z0={4.1} z1={4.8} fill={C.sage} />
    </g>
  );
}

function Consumer() {
  return (
    <g>
      <Box at={[-3.4, -2.6, 0]} size={[2.2, 4.4, 2.0]} c={{ top: C.tanLight, left: C.coffeeLight, right: C.coffee }} />
      <Cyl c={[-2.6, -1.4]} r={0.45} z={2} h={0.9} top={C.parchment} side={C.ochre} />
      <Cyl c={[-2.0, 0.6]} r={0.35} z={2} h={0.7} top={C.parchment} side={C.sage} />
      <Cyl c={[1.2, 0.4]} r={0.75} z={0} h={2.4} top={C.cadet} side={C.cadetLight} />
      <Cyl c={[1.2, 0.4]} r={1.05} z={2.4} h={2.3} top={C.coffeeLight} side={C.coffee} />
      <Sphere at={[1.2, 0.4, 5.6]} r={0.9} fill={C.tanLight} />
      <Box at={[-0.4, 0.9, 3.0]} size={[0.9, 0.6, 0.7]} c={CRATE} />
    </g>
  );
}

function Blister() {
  const pills: [number, number][] = [];
  for (let i = 0; i < 4; i++) for (let j = 0; j < 2; j++) pills.push([-2.0 + i * 1.25, -1.0 + j * 1.6]);
  return (
    <g>
      <Box at={[-2.8, -1.9, 0.2]} size={[5.6, 3.8, 0.35]} c={METAL} />
      {pills.map(([x, y]) => <Cyl key={`${x}${y}`} c={[x + 0.2, y + 0.2]} r={0.5} z={0.55} h={0.35} top={C.tan} side={C.coffeeLight} sw={0.4} />)}
    </g>
  );
}
function Bottle() {
  return (
    <g>
      <Cyl c={[0, 0]} r={1.6} z={0.2} h={3.4} top={C.ochre} side={C.ochre} />
      <Cyl c={[0, 0]} r={1.62} z={1.2} h={1.3} top={C.parchment} side={C.parchment} />
      <Cyl c={[0, 0]} r={1.15} z={3.6} h={0.9} top={C.tanLight} side={C.parchment} />
    </g>
  );
}
function Vial() {
  return (
    <g>
      <Cyl c={[0, 0]} r={1.0} z={0.2} h={3.6} top={C.slateMist} side={C.slateLight} />
      <Cyl c={[0, 0]} r={1.02} z={0.4} h={1.6} top={C.sage} side={C.sage} />
      <Cyl c={[0, 0]} r={0.8} z={3.8} h={0.8} top={C.coffeeLight} side={C.coffee} />
    </g>
  );
}

const ART: Record<StickerKind, () => JSX.Element> = {
  SUPPLIER: Supplier, MANUFACTURER: Manufacturer, DISTRIBUTOR: Distributor, RETAILER: Retailer, CONSUMER: Consumer,
  BLISTER: Blister, BOTTLE: Bottle, VIAL: Vial,
};
const TOKEN_PLINTH: Partial<Record<StickerKind, string>> = { BLISTER: C.tan, BOTTLE: C.coffeeLight, VIAL: C.slate };

export const Sticker = memo(function Sticker({
  kind, size = 64, plinth = true, plinthColor, className, title,
}: {
  kind: StickerKind; size?: number; plinth?: boolean; plinthColor?: string; className?: string; title?: string;
}) {
  const Art = ART[kind];
  const color = plinthColor ?? ROLE_COLOR[kind] ?? TOKEN_PLINTH[kind] ?? C.slate;
  const r = 6.3;
  const rx = r * 1.2247 * U;
  const ry = r * 0.7071 * U;
  return (
    <svg viewBox="-50 -60 100 100" width={size} height={size} className={className} role={title ? "img" : undefined}
      aria-hidden={title ? undefined : true}>
      {title && <title>{title}</title>}
      {plinth && (
        <g>
          <ellipse cx={4} cy={14} rx={rx} ry={ry} fill={C.ink} opacity={0.35} />
          <path d={`M${-rx},0 L${-rx},${1.3 * U} A${rx},${ry} 0 0 0 ${rx},${1.3 * U} L${rx},0 Z`} fill={shade(color, 0.62)} />
          <ellipse cx={0} cy={0} rx={rx} ry={ry} fill={color} />
          <ellipse cx={0} cy={0} rx={rx - 3} ry={ry - 1.8} fill="none" stroke={shade(color, 1.18)} strokeWidth={1} />
        </g>
      )}
      <Art />
    </svg>
  );
});

export function stickerFor(type: string): StickerKind {
  return (["SUPPLIER", "MANUFACTURER", "DISTRIBUTOR", "RETAILER", "CONSUMER"].includes(type) ? type : "BLISTER") as StickerKind;
}
