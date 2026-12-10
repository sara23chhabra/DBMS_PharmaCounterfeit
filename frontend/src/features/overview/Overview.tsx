import { AnimatePresence, motion, useMotionValue, useReducedMotion, useSpring } from "framer-motion";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { useGraph, useHealth, useLedgerStatus } from "@/api/queries";
import { Pattern } from "@/components/Pattern";
import { Sticker, type StickerKind } from "@/components/stickers/Sticker";
import { WireCube } from "@/components/WireCube";
import { CountUp, Skeleton } from "@/components/ui/misc";
import { C } from "@/theme/tokens";
import { cn } from "@/lib/utils";

const PURPOSE =
  "Every handover of a medicine pack is recorded in MySQL and sealed into a hash-linked ledger, so a fake or altered pack shows up the moment someone checks it.";

export default function Overview() {
  return (
    <div className="bg-ink">
      <Hero />
      <Architecture />
      <FlowPreview />
      <Launch />
    </div>
  );
}

function Hero() {
  const words = PURPOSE.split(" ");
  return (
    <section className="relative overflow-hidden border-b border-cadet-light">
      <Pattern className="inset-y-0 right-0 hidden w-[34%] md:block" opacity={0.32} drift={10} />
      <div className="relative mx-auto max-w-[1280px] px-6 pb-14 pt-16 md:pb-16 md:pt-20">
        <motion.h1 initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5 }}
          className="display text-[clamp(48px,7vw,96px)] leading-[0.95] text-tan">
          PharmaCounterfeit
        </motion.h1>
        <p className="mt-6 max-w-[34ch] text-[clamp(20px,2.2vw,27px)] font-medium leading-snug text-tan-light" aria-label={PURPOSE}>
          {words.map((w, i) => (
            <motion.span key={i} aria-hidden className="inline-block"
              initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.25 + i * 0.035, duration: 0.35 }}>
              {w}&nbsp;
            </motion.span>
          ))}
        </p>
        <Snapshot />
      </div>
    </section>
  );
}

function Snapshot() {
  const health = useHealth();
  const graph = useGraph();
  const ledger = useLedgerStatus(false);
  const up = (ok: boolean | undefined, label: string) => (
    <div className="flex items-center gap-2.5">
      <span className="relative flex h-3 w-3">
        {ok && <span className="pulse-ring absolute inset-0 rounded-full bg-sage" />}
        <span className={cn("relative h-3 w-3 rounded-full", ok ? "bg-sage" : "bg-brick")} />
      </span>
      <span className="text-tan-light">{label}</span>
      <span className="text-[13px] text-slate-light">{ok === undefined ? "checking" : ok ? "connected" : "down"}</span>
    </div>
  );
  const stat = (label: string, v: number | undefined) => (
    <div className="min-w-[130px]">
      <div className="text-[13px] font-semibold text-slate-light">{label}</div>
      {v === undefined ? <Skeleton className="mt-1 h-9 w-24" /> : <CountUp value={v} className="display block text-[38px] leading-tight text-tan" />}
    </div>
  );
  const down = health.isError;
  return (
    <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.9 }}
      className="mt-12 flex max-w-[980px] flex-wrap items-end gap-x-10 gap-y-5 border-t border-slate/60 pt-6">
      {stat("Participants", graph.data?.summary.total_nodes)}
      {stat("Active trading links", graph.data?.summary.total_edges)}
      {stat("Sealed ledger blocks", ledger.data?.mongo_ledger.total_blocks)}
      <div className="flex flex-col gap-2 pb-1">
        {up(down ? false : health.data?.mysql, "MySQL")}
        {up(down ? false : health.data?.mongodb, "MongoDB")}
      </div>
      {down && <p className="w-full text-sm text-[#e5a3a7]">The backend is not answering. Start FastAPI on port 8000 and this page fills in on its own.</p>}
    </motion.div>
  );
}

/* ---------------- architecture ---------------- */
function Architecture() {
  const reduce = useReducedMotion();
  const pulse = (path: string, delay: number, color: string) =>
    reduce ? null : (
      <rect width="14" height="6" rx="3" fill={color}>
        <animateMotion dur="2.4s" begin={`${delay}s`} repeatCount="indefinite" path={path} rotate="auto" />
      </rect>
    );
  const p1 = "M150,120 C230,120 250,120 330,120";
  const p2 = "M520,120 C600,120 620,120 700,120";
  return (
    <section className="border-b border-cadet-light bg-cadet">
      <div className="mx-auto grid max-w-[1280px] gap-10 px-6 py-16 md:grid-cols-[1fr_1.4fr] md:items-center">
        <div>
          <h2 className="display text-[40px] leading-tight text-tan">Two databases, one record of truth</h2>
          <p className="mt-4 max-w-[48ch] text-slate-mist">
            Every operation runs in MySQL first, through stored procedures and triggers that check who is allowed to do what.
            Moments later, a background job seals it into MongoDB as a block that carries the hash of the block before it.
          </p>
          <p className="mt-3 max-w-[48ch] text-slate-light">
            The ledger is simulated: one MongoDB collection, not a public blockchain. Changing any sealed record breaks the chain from that point on.
          </p>
        </div>
        <svg viewBox="0 0 860 250" className="w-full" role="img" aria-label="An operation goes into MySQL, then seals into a MongoDB block">
          {/* operation */}
          <g transform="translate(70,120)">
            <circle r="56" fill={C.cadetDeep} stroke={C.slate} />
            <foreignObject x="-40" y="-46" width="80" height="80"><Sticker kind="MANUFACTURER" size={80} /></foreignObject>
            <text y="84" textAnchor="middle" fill={C.tanLight} fontSize="15" fontWeight="700">An operation</text>
            <text y="104" textAnchor="middle" fill={C.slateLight} fontSize="12.5">dispatch, receipt, sale</text>
          </g>
          <path d={p1} stroke={C.slate} strokeWidth="2" fill="none" strokeDasharray="5 6" className="flow-dash" />
          {pulse(p1, 0, C.tan)}
          {/* MySQL drum */}
          <g transform="translate(425,62)">
            <path d="M-85,0 L-85,105 A85,22 0 0 0 85,105 L85,0" fill={C.coffee} stroke={C.coffeeLight} />
            <ellipse cx="0" cy="0" rx="85" ry="22" fill={C.coffeeLight} stroke={C.tan} />
            <path d="M-85,38 A85,22 0 0 0 85,38 M-85,72 A85,22 0 0 0 85,72" stroke={C.coffeeDark} fill="none" />
            <text y="64" textAnchor="middle" fill={C.parchment} fontSize="22" className="display" fontFamily="DM Serif Display">MySQL</text>
            <text y="160" textAnchor="middle" fill={C.tanLight} fontSize="14" fontWeight="700">Relational operations</text>
            <text y="179" textAnchor="middle" fill={C.slateLight} fontSize="12.5">roles, procedures, triggers</text>
          </g>
          <path d={p2} stroke={C.slate} strokeWidth="2" fill="none" strokeDasharray="5 6" className="flow-dash" />
          {pulse(p2, 1.2, C.tan)}
          {/* MongoDB chain */}
          <g transform="translate(700,70)">
            {[0, 1, 2].map((i) => (
              <foreignObject key={i} x={i * 44} y={i % 2 ? 8 : 0} width="56" height="64">
                <WireCube state="SEALED" seed={`arch${i}`} size={52} />
              </foreignObject>
            ))}
            <text x="72" y="112" textAnchor="middle" fill={C.tanLight} fontSize="14" fontWeight="700">MongoDB ledger</text>
            <text x="72" y="131" textAnchor="middle" fill={C.slateLight} fontSize="12.5">hash-linked blocks</text>
          </g>
        </svg>
      </div>
    </section>
  );
}

/* ---------------- end-to-end flow ---------------- */
const STEPS: { kind: StickerKind; title: string; text: string }[] = [
  { kind: "SUPPLIER", title: "Raw material lot", text: "A supplier ships an ingredient lot; its weight and certificate are recorded." },
  { kind: "MANUFACTURER", title: "Manufacturing", text: "The lot goes into a batch, QC approves it, and each pack gets a unique serial." },
  { kind: "DISTRIBUTOR", title: "Distributor", text: "Packs are dispatched and counted on arrival; missing packs raise a flag." },
  { kind: "RETAILER", title: "Retailer", text: "The pharmacy receives the packs and sells each serial exactly once." },
  { kind: "CONSUMER", title: "Consumer", text: "The buyer types the Pack ID and sees where it has been, and whether it is genuine." },
];

function FlowPreview() {
  const reduce = useReducedMotion();
  const [step, setStep] = useState(0);
  const [hover, setHover] = useState<number | null>(null);
  useEffect(() => {
    if (hover !== null || reduce) return;
    const t = window.setInterval(() => setStep((s) => (s + 1) % (STEPS.length + 1)), 1500);
    return () => window.clearInterval(t);
  }, [hover, reduce]);
  const at = Math.min(step, STEPS.length - 1);
  return (
    <section className="border-b border-cadet-light bg-ink">
      <div className="mx-auto max-w-[1280px] px-6 py-16">
        <h2 className="display text-[40px] leading-tight text-tan">From lot to counter, one block per handover</h2>
        <p className="mt-3 max-w-[60ch] text-slate-light">Hover a stage to pause and read what happens there.</p>
        <div className="relative mt-12 px-[6%]">
          <div className="absolute left-[6%] right-[6%] top-[52px] h-[2px] bg-slate/50" />
          <motion.div className="absolute left-[6%] top-[52px] h-[2px] bg-tan" initial={false}
            animate={{ width: `calc(${(at / (STEPS.length - 1)) * 88}%)` }} transition={{ duration: 0.6 }} />
          <div className="relative flex justify-between">
            {STEPS.map((s, i) => (
              <button key={s.kind} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}
                onFocus={() => setHover(i)} onBlur={() => setHover(null)}
                className="group relative flex w-[110px] flex-col items-center text-center">
                <motion.div animate={{ scale: i === at ? 1.08 : 1, opacity: i <= at ? 1 : 0.55 }} className="idle-float" style={{ animationDelay: `${i * 0.4}s` }}>
                  <Sticker kind={s.kind} size={104} />
                </motion.div>
                <span className={cn("mt-1 text-sm font-bold", i <= at ? "text-tan" : "text-slate-light")}>{s.title}</span>
              </button>
            ))}
          </div>
          {/* the travelling pack */}
          <motion.div className="pointer-events-none absolute -top-[22px] z-10" initial={false}
            animate={{ left: `calc(6% + ${(at / (STEPS.length - 1)) * 88}% - 30px)` }} transition={{ type: "spring", stiffness: 90, damping: 16 }}>
            <Sticker kind="BLISTER" size={60} plinth={false} />
          </motion.div>
        </div>
        <div className="relative mt-6 h-[92px] px-[6%]">
          {STEPS.map((s, i) => (
            <AnimatePresence key={s.kind}>
              {i <= at && step < STEPS.length + 1 && (
                <motion.div className="absolute top-0 -translate-x-1/2" style={{ left: `calc(6% + ${(i / (STEPS.length - 1)) * 88}%)` }}
                  initial={{ opacity: 0, y: -12, scale: 0.6 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, scale: 0.8 }}>
                  <WireCube state="SEALED" seed={`flow${i}`} size={56} assemble />
                </motion.div>
              )}
            </AnimatePresence>
          ))}
          <svg className="pointer-events-none absolute inset-x-[6%] top-[30px] h-2 w-[88%]" preserveAspectRatio="none" viewBox="0 0 100 2">
            <motion.line x1="0" y1="1" x2="100" y2="1" stroke={C.tan} strokeWidth="0.6" strokeDasharray="1 1.4" vectorEffect="non-scaling-stroke"
              initial={false} animate={{ pathLength: at / (STEPS.length - 1) }} transition={{ duration: 0.6 }} />
          </svg>
        </div>
        <div className="mt-2 min-h-[48px] text-center" aria-live="polite">
          <AnimatePresence mode="wait">
            <motion.p key={hover ?? at} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
              className="mx-auto max-w-[56ch] text-tan-light">
              {STEPS[hover ?? at].text}
            </motion.p>
          </AnimatePresence>
        </div>
      </div>
    </section>
  );
}

/* ---------------- launch cards ---------------- */
function Tilt({ children, className }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const rx = useSpring(useMotionValue(0), { stiffness: 200, damping: 18 });
  const ry = useSpring(useMotionValue(0), { stiffness: 200, damping: 18 });
  const reduce = useReducedMotion();
  return (
    <motion.div ref={ref} className={className} style={{ rotateX: rx, rotateY: ry, transformPerspective: 900 }}
      whileHover={{ y: -6 }}
      onPointerMove={(e) => {
        if (reduce || !ref.current) return;
        const r = ref.current.getBoundingClientRect();
        ry.set(((e.clientX - r.left) / r.width - 0.5) * 8);
        rx.set(-((e.clientY - r.top) / r.height - 0.5) * 8);
      }}
      onPointerLeave={() => { rx.set(0); ry.set(0); }}>
      {children}
    </motion.div>
  );
}

function MiniGraph() {
  const pts = [[20, 60], [80, 30], [80, 90], [145, 45], [145, 80], [210, 60]];
  const route = "M20,60 L80,30 L145,45 L210,60";
  return (
    <svg viewBox="0 0 230 120" className="h-[110px] w-full">
      {[[0, 1], [0, 2], [1, 3], [2, 4], [1, 4], [3, 5], [4, 5]].map(([a, b]) => (
        <line key={`${a}${b}`} x1={pts[a][0]} y1={pts[a][1]} x2={pts[b][0]} y2={pts[b][1]} stroke={C.coffeeLight} strokeWidth="1.5" />
      ))}
      <path d={route} stroke={C.tan} strokeWidth="2.5" fill="none" strokeDasharray="6 6" className="flow-dash" />
      {pts.map(([x, y], i) => <circle key={i} cx={x} cy={y} r="7" fill={C.coffeeDark} stroke={C.tan} strokeWidth="1.5" />)}
      <rect width="12" height="6" rx="3" fill={C.parchment}><animateMotion dur="2.6s" repeatCount="indefinite" path={route} rotate="auto" /></rect>
    </svg>
  );
}
function MiniChain() {
  return (
    <div className="flex h-[110px] items-center justify-center gap-1">
      {[0, 1, 2].map((i) => (
        <div key={i} className="flex items-center gap-1">
          <WireCube state="SEALED" seed={`mini${i}`} size={54} />
          {i < 2 && <span className="h-[2px] w-5 border-t-2 border-dotted border-tan" />}
        </div>
      ))}
    </div>
  );
}
function MiniSeal() {
  return (
    <div className="flex h-[110px] items-center justify-center">
      <motion.div animate={{ rotate: [-14, -8, -14], scale: [1, 1.05, 1] }} transition={{ duration: 3, repeat: Infinity }}
        className="display rounded-md border-[3px] border-double border-sage px-5 py-1.5 text-[30px] text-[#b5c7b0]">
        Genuine
      </motion.div>
    </div>
  );
}

function Launch() {
  const cards = [
    { to: "/supply-chain", title: "Overall Supply Chain Journey", text: "The live network of 100+ participants, the demonstrated pack's route, and each role's workspace.", art: <MiniGraph /> },
    { to: "/ledger", title: "Hash-Linked Ledger Visualization", text: "Blocks appear as each operation is sealed, and break visibly when a record is tampered with.", art: <MiniChain /> },
    { to: "/verify", title: "Consumer Verification Journey", text: "Type a Pack ID to see its verdict, its route, and exactly where anything was changed.", art: <MiniSeal /> },
  ];
  return (
    <section className="relative overflow-hidden bg-cadet">
      <div className="mx-auto max-w-[1280px] px-6 py-16">
        <div className="grid gap-6 md:grid-cols-3">
          {cards.map((c, i) => (
            <motion.div key={c.to} initial={{ opacity: 0, y: 18 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, amount: 0.15 }} transition={{ delay: i * 0.1 }}>
              <Tilt className="h-full">
                <Link to={c.to} className="panel-coffee group flex h-full flex-col p-6 shadow-plate transition-colors hover:border-tan">
                  <div className="rounded-xl border border-coffee-light bg-coffee-dark/70 px-2">{c.art}</div>
                  <h3 className="display mt-5 text-[26px] leading-tight text-tan">{c.title}</h3>
                  <p className="mt-2 flex-1 text-[14.5px] text-tan-light/90">{c.text}</p>
                  <span className="mt-5 inline-flex items-center gap-1.5 text-sm font-bold text-tan">
                    Open <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
                  </span>
                </Link>
              </Tilt>
            </motion.div>
          ))}
        </div>
      </div>
    </section>
  );
}
