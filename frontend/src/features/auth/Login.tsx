import { AnimatePresence, motion } from "framer-motion";
import { Check, Lock } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useMutation, useQuery } from "@tanstack/react-query";
import { authApi } from "@/api/auth";
import { ApiError } from "@/api/client";
import type { LoginTargets } from "@/api/types";
import { Pattern } from "@/components/Pattern";
import { Sticker, type StickerKind } from "@/components/stickers/Sticker";
import { Button } from "@/components/ui/button";
import { ErrorBox, Skeleton } from "@/components/ui/misc";
import { useSession } from "@/store/session";
import { C, ROLE_LABEL } from "@/theme/tokens";
import { cn } from "@/lib/utils";

// Role-bound login. The page states which role (and participant) it accepts,
// and the backend rejects any other account with ROLE_MISMATCH or
// PARTICIPANT_MISMATCH. Nothing here logs anyone in on its own.

const CAPABILITY_TEXT: Record<string, string> = {
  view_material_lots: "Inspect raw material lots",
  view_batches: "View batches",
  create_batch: "Create PENDING batches",
  generate_packs: "Generate serialised packs for approved batches",
  dispatch_shipment: "Dispatch shipments",
  view_incoming_shipments: "Inspect incoming shipments",
  receive_shipment: "Confirm receipt of shipments",
  view_stock: "View in-stock packs",
  sell_pack: "Sell individual packs",
  approve_batch: "Approve PENDING batches",
  recall_batch: "Recall batches",
  tamper_mysql: "Simulate tampering of a MySQL record",
  tamper_mongo: "Simulate tampering of a ledger block",
  revert_tamper: "Revert tampering",
  reconcile: "Run the integrity reconciliation",
  seal_ledger: "Seal pending records into the ledger",
};

const ERROR_EXPLAIN: Record<string, string> = {
  INVALID_CREDENTIALS: "MySQL refused this username and password.",
  ROLE_MISMATCH: "These credentials belong to a different role, so this screen turned them away.",
  PARTICIPANT_MISMATCH: "This account belongs to a different participant than the one this screen is for.",
};

interface Target {
  kind: StickerKind;
  plinth?: string;
  title: string;
  subtitle: string;
  username: string;
  expected_role: string;
  expected_participant_id: number | null;
  capabilities: string[];
}

function resolveTarget(t: LoginTargets, role: string | null, pid: number | null): Target | null {
  if (role === "app" || role === "admin") {
    const s = t.system_roles.find((r) => r.workspace_type === role || r.login_username === role);
    if (!s) return null;
    return {
      kind: role === "admin" ? "VIAL" : "BLISTER",
      plinth: role === "admin" ? C.mortuum : C.coffee,
      title: s.label === "System Administrator" ? "System Admin" : s.label,
      subtitle: role === "admin" ? "Tamper and revert controls for the demo" : "Approvals, distributor dispatch and recalls",
      username: s.login_username,
      expected_role: s.expected_role,
      expected_participant_id: null,
      capabilities: s.capabilities,
    };
  }
  const w = t.participant_workspaces.find((p) => p.participant_id === pid);
  if (!w) return null;
  return {
    kind: w.participant_type as StickerKind,
    title: `${ROLE_LABEL[w.participant_type]}, ${w.name}`,
    subtitle: `Participant p_${w.participant_id}${w.city ? `, ${w.city}` : ""}`,
    username: w.login_username,
    expected_role: w.expected_role,
    expected_participant_id: w.participant_id,
    capabilities: w.capabilities,
  };
}

export default function Login() {
  const [params] = useSearchParams();
  const role = params.get("role");
  const pid = params.get("pid") ? Number(params.get("pid")) : null;
  const next = params.get("next") || "/supply-chain";
  const targets = useQuery({ queryKey: ["login-targets"], queryFn: authApi.targets, staleTime: 60_000 });
  const target = targets.data ? resolveTarget(targets.data, role, pid) : null;

  return (
    <div className="relative grid min-h-[calc(100vh-var(--topbar-h))] overflow-hidden bg-ink md:grid-cols-[1fr_1fr]">
      <Pattern className="inset-y-0 left-0 w-[46%]" opacity={0.2} />
      {targets.isLoading ? (
        <div className="col-span-2 grid place-items-center"><Skeleton className="h-64 w-[420px]" /></div>
      ) : targets.isError ? (
        <div className="col-span-2 grid place-items-center px-6"><ErrorBox error={targets.error} className="max-w-md" /></div>
      ) : !target ? (
        <Chooser t={targets.data!} next={next} />
      ) : (
        <LoginForm key={`${role}-${pid}`} target={target} next={next} />
      )}
    </div>
  );
}

function LoginForm({ target, next }: { target: Target; next: string }) {
  const nav = useNavigate();
  const setSession = useSession((s) => s.setSession);
  const [username, setUsername] = useState(target.username);
  const [password, setPassword] = useState("");
  const [touched, setTouched] = useState(false);
  const [shakeKey, setShakeKey] = useState(0);
  const [done, setDone] = useState(false);
  const login = useMutation({
    mutationFn: () => authApi.login({ username: username.trim(), password, expected_role: target.expected_role, expected_participant_id: target.expected_participant_id }),
    onSuccess: (r) => {
      setSession(r.token, r.user);
      setDone(true);
      window.setTimeout(() => nav(`${next}${next.includes("?") ? "&" : "?"}workspace=open`), 900);
    },
    onError: () => setShakeKey((k) => k + 1),
  });
  const userErr = touched && !username.trim() ? "Enter the MySQL username." : null;
  const passErr = touched && !password ? "Enter the password." : null;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (!username.trim() || !password) { setShakeKey((k) => k + 1); return; }
    login.mutate();
  };
  const code = login.error instanceof ApiError ? login.error.code : null;

  return (
    <>
      <div className="relative hidden flex-col items-center justify-center p-10 md:flex">
        <div className="relative">
          <motion.div className="idle-float" initial={{ scale: 0.8, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}>
            <Sticker kind={target.kind} plinthColor={target.plinth} size={300} />
          </motion.div>
          <AnimatePresence>
            {done && (
              <motion.div className="absolute right-2 top-8 grid h-24 w-24 place-items-center rounded-full border-4 border-tan bg-cadet text-tan shadow-glow"
                initial={{ scale: 2.4, opacity: 0, rotate: -30 }} animate={{ scale: 1, opacity: 1, rotate: -8 }}
                transition={{ type: "spring", stiffness: 300, damping: 16 }}>
                <Check className="h-12 w-12" strokeWidth={3} />
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
      <div className="relative flex items-center justify-center bg-cadet/95 px-6 py-12 md:border-l md:border-cadet-light">
        <motion.form key={shakeKey} onSubmit={submit} noValidate className={cn("w-full max-w-[440px]", shakeKey > 0 && "shake")}
          initial={false}>
          <div className="flex items-center gap-2 text-[13px] font-semibold text-slate-light">
            <Lock className="h-3.5 w-3.5" /> Role-bound login
          </div>
          <h1 className="display mt-2 text-[34px] leading-tight text-tan">{target.title}</h1>
          <p className="mt-1 text-slate-light">{target.subtitle}</p>

          <dl className="kv mt-5 rounded-lg border border-cadet-light bg-cadet-deep/60 px-4 py-3">
            <dt>Accepts role</dt><dd className="font-mono text-[13px]">{target.expected_role}</dd>
            {target.expected_participant_id !== null && (<><dt>Participant</dt><dd className="font-mono text-[13px]">{target.expected_participant_id}</dd></>)}
          </dl>

          <div className="mt-6 space-y-4">
            <div>
              <label htmlFor="u" className="field-label">MySQL username</label>
              <input id="u" className={cn("input-dark font-mono", userErr && "border-brick")} value={username} autoComplete="username"
                onChange={(e) => setUsername(e.target.value)} aria-invalid={!!userErr} aria-describedby={userErr ? "u-err" : undefined} />
              {userErr && <p id="u-err" className="mt-1 text-[13px] text-[#e5a3a7]">{userErr}</p>}
            </div>
            <div>
              <label htmlFor="p" className="field-label">Password</label>
              <input id="p" type="password" className={cn("input-dark", passErr && "border-brick")} value={password} autoFocus autoComplete="current-password"
                onChange={(e) => setPassword(e.target.value)} aria-invalid={!!passErr} aria-describedby={passErr ? "p-err" : undefined} />
              {passErr && <p id="p-err" className="mt-1 text-[13px] text-[#e5a3a7]">{passErr}</p>}
            </div>
          </div>

          {login.error && (
            <div className="mt-4">
              {code && ERROR_EXPLAIN[code] && <p className="mb-2 font-semibold text-[#e5a3a7]">{ERROR_EXPLAIN[code]}</p>}
              <ErrorBox error={login.error} />
            </div>
          )}

          <Button type="submit" size="lg" className="mt-6 w-full" busy={login.isPending} disabled={done}>
            {done ? "Logged in" : "Log in"}
          </Button>

          <div className="mt-7">
            <div className="text-[13px] font-semibold text-slate-light">This workspace can</div>
            <ul className="mt-2 grid gap-1 text-sm text-slate-mist">
              {target.capabilities.map((c) => (
                <li key={c} className="flex items-center gap-2"><span className="h-1.5 w-1.5 rounded-full bg-tan" />{CAPABILITY_TEXT[c] ?? c}</li>
              ))}
            </ul>
          </div>
        </motion.form>
      </div>
    </>
  );
}

function Chooser({ t, next }: { t: LoginTargets; next: string }) {
  const n = encodeURIComponent(next);
  const items = [
    ...t.participant_workspaces.map((w) => ({
      to: `/login?role=${w.participant_type}&pid=${w.participant_id}&next=${n}`, kind: w.participant_type as StickerKind,
      title: w.name, sub: `${ROLE_LABEL[w.participant_type]}, p_${w.participant_id}`, plinth: undefined as string | undefined,
    })),
    ...t.system_roles.map((s) => ({
      to: `/login?role=${s.workspace_type}&next=${n}`, kind: (s.workspace_type === "admin" ? "VIAL" : "BLISTER") as StickerKind,
      title: s.workspace_type === "admin" ? "System Admin" : s.label, sub: s.login_username,
      plinth: s.workspace_type === "admin" ? C.mortuum : C.coffee,
    })),
  ];
  return (
    <div className="relative col-span-2 mx-auto w-full max-w-[1000px] px-6 py-14">
      <h1 className="display text-[40px] text-tan">Choose a workspace</h1>
      <p className="mt-2 text-slate-light">Each login is checked by MySQL against the role shown. Suppliers are read-only and have no login.</p>
      <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {items.map((it) => (
          <Link key={it.to} to={it.to} className="panel flex items-center gap-4 p-4 transition-colors hover:border-tan">
            <Sticker kind={it.kind} plinthColor={it.plinth} size={72} />
            <div>
              <div className="font-bold text-tan-light">{it.title}</div>
              <div className="text-[13px] text-slate-light">{it.sub}</div>
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}
