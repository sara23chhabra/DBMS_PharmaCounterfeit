import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export const cn = (...inputs: ClassValue[]) => twMerge(clsx(inputs));

const dt = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
const d = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric" });

/** Backend timestamps come as "YYYY-MM-DD HH:MM:SS" or ISO; both are local time. */
function parse(v: string) {
  return new Date(v.includes("T") ? v : v.replace(" ", "T"));
}
export const fmtTime = (v?: string | null) => (v ? dt.format(parse(v)) : "");
export const fmtDate = (v?: string | null) => (v ? d.format(parse(v)) : "");
export const num = (n?: number | null) => (n === null || n === undefined ? "0" : Math.round(n).toLocaleString("en-IN"));
export const shortHash = (h?: string | null, n = 8) => (!h ? "" : h.length <= n * 2 + 1 ? h : `${h.slice(0, n)}...${h.slice(-4)}`);
export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Tiny seeded random generator, so a block always draws the same facets. */
export function seeded(seed: string) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return () => {
    h += 0x6d2b79f5;
    let t = h;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
