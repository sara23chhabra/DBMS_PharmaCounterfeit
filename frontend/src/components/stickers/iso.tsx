// A tiny isometric drawing kit. World units: x runs to the lower right, y to the
// lower left, z up. One unit is U pixels on screen.
export const U = 6;
const COS = 0.8660254;
const SIN = 0.5;

export type V3 = [number, number, number];
export function P([x, y, z]: V3): [number, number] {
  return [(x - y) * COS * U, ((x + y) * SIN - z) * U];
}
const pts = (vs: V3[]) => vs.map((v) => P(v).map((n) => n.toFixed(2)).join(",")).join(" ");

export interface Shade { top: string; left: string; right: string; stroke?: string }

/** A rectangular prism with its three visible faces. */
export function Box({ at, size, c, sw = 0.6 }: { at: V3; size: V3; c: Shade; sw?: number }) {
  const [x, y, z] = at;
  const [w, d, h] = size;
  const s = c.stroke ?? "rgba(13,19,28,0.55)";
  return (
    <g strokeLinejoin="round" stroke={s} strokeWidth={sw}>
      <polygon points={pts([[x, y + d, z], [x + w, y + d, z], [x + w, y + d, z + h], [x, y + d, z + h]])} fill={c.left} />
      <polygon points={pts([[x + w, y, z], [x + w, y + d, z], [x + w, y + d, z + h], [x + w, y, z + h]])} fill={c.right} />
      <polygon points={pts([[x, y, z + h], [x + w, y, z + h], [x + w, y + d, z + h], [x, y + d, z + h]])} fill={c.top} />
    </g>
  );
}

/** A rectangle painted on the lower-left face (constant y) of something. */
export function FaceY({ y, x0, x1, z0, z1, fill }: { y: number; x0: number; x1: number; z0: number; z1: number; fill: string }) {
  return <polygon points={pts([[x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1]])} fill={fill} />;
}
/** A rectangle painted on the lower-right face (constant x) of something. */
export function FaceX({ x, y0, y1, z0, z1, fill }: { x: number; y0: number; y1: number; z0: number; z1: number; fill: string }) {
  return <polygon points={pts([[x, y0, z0], [x, y1, z0], [x, y1, z1], [x, y0, z1]])} fill={fill} />;
}

/** A vertical cylinder standing on (cx, cy, z). */
export function Cyl({ c, r, z, h, top, side, stroke = "rgba(13,19,28,0.55)", sw = 0.6 }: {
  c: [number, number]; r: number; z: number; h: number; top: string; side: string; stroke?: string; sw?: number;
}) {
  const rx = r * 1.2247 * U;
  const ry = r * 0.7071 * U;
  const [bx, by] = P([c[0], c[1], z]);
  const [tx, ty] = P([c[0], c[1], z + h]);
  const d = `M${bx - rx},${ty} L${bx - rx},${by} A${rx},${ry} 0 0 0 ${bx + rx},${by} L${bx + rx},${ty} Z`;
  return (
    <g stroke={stroke} strokeWidth={sw}>
      <path d={d} fill={side} />
      <ellipse cx={tx} cy={ty} rx={rx} ry={ry} fill={top} />
    </g>
  );
}

/** A sloped two-face roof over a box footprint, ridge running along x. */
export function Roof({ at, size, rise, c }: { at: V3; size: [number, number]; rise: number; c: Shade }) {
  const [x, y, z] = at;
  const [w, d] = size;
  const m = y + d / 2;
  const s = c.stroke ?? "rgba(13,19,28,0.55)";
  return (
    <g stroke={s} strokeWidth={0.6} strokeLinejoin="round">
      <polygon points={pts([[x, y, z], [x + w, y, z], [x + w, m, z + rise], [x, m, z + rise]])} fill={c.top} />
      <polygon points={pts([[x, y + d, z], [x + w, y + d, z], [x + w, m, z + rise], [x, m, z + rise]])} fill={c.left} />
      <polygon points={pts([[x + w, y, z], [x + w, y + d, z], [x + w, m, z + rise]])} fill={c.right} />
    </g>
  );
}

export function Sphere({ at, r, fill }: { at: V3; r: number; fill: string }) {
  const [x, y] = P(at);
  return <circle cx={x} cy={y} r={r * U} fill={fill} stroke="rgba(13,19,28,0.55)" strokeWidth={0.6} />;
}
