import { motion } from "framer-motion";
import { useEffect, useRef } from "react";
import { useUi } from "@/store/ui";
import { KeyRound, LogOut, ShieldAlert } from "lucide-react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import { authApi } from "@/api/auth";
import { useIntegrity } from "@/api/queries";
import { useSession } from "@/store/session";
import { ROLE_LABEL } from "@/theme/tokens";
import type { SessionUser } from "@/api/types";
import { cn } from "@/lib/utils";

const LINKS = [
  { to: "/", label: "Overview" },
  { to: "/supply-chain", label: "Supply Chain" },
  { to: "/ledger", label: "Ledger Explorer" },
  { to: "/verify", label: "Consumer Verify" },
];

export function sessionLabel(u: SessionUser) {
  if (u.role === "role_admin") return "System Admin";
  if (u.role === "role_app") return "Operations Desk";
  const role = u.participant_type ? ROLE_LABEL[u.participant_type] : u.workspace_type;
  return `${role}, ${u.participant_name ?? ""}`;
}

export function TopBar() {
  const { user, clear } = useSession();
  const { data: integrity } = useIntegrity();
  const loc = useLocation();
  const nav = useNavigate();
  const failing = integrity && !integrity.passed;
  // Remember when the backend goes from failed back to passed, for the ledger's restored message
  const setRestoredAt = useUi((s) => s.setRestoredAt);
  const wasFailing = useRef(false);
  useEffect(() => {
    if (!integrity) return;
    if (wasFailing.current && integrity.passed) setRestoredAt(Date.now());
    wasFailing.current = !integrity.passed;
  }, [integrity, setRestoredAt]);
  const next = encodeURIComponent(loc.pathname === "/login" ? "/supply-chain" : loc.pathname);

  return (
    <header className="sticky top-0 z-30 h-[var(--topbar-h)] border-b border-cadet-light bg-cadet">
      <div className="mx-auto flex h-full max-w-[1600px] items-center gap-3 px-4 lg:gap-6 lg:px-5">
        <Link to="/" className="display shrink-0 text-[19px] leading-none text-tan lg:text-[22px]" aria-label="PharmaCounterfeit, overview">
          PharmaCounterfeit
        </Link>
        <nav className="flex flex-1 justify-center" aria-label="Main">
          <ul className="flex items-center gap-1">
            {LINKS.map((l) => (
              <li key={l.to}>
                <NavLink to={l.to} end={l.to === "/"}
                  className={({ isActive }) => cn("relative block whitespace-nowrap px-2 py-2 text-[13.5px] font-semibold transition-colors lg:px-3 lg:text-[14px]",
                    isActive ? "text-tan" : "text-slate-light hover:text-tan-light")}>
                  {({ isActive }) => (
                    <>
                      {l.label}
                      {l.to === "/ledger" && failing && (
                        <span className="absolute right-0.5 top-1.5 h-2 w-2 rounded-full bg-brick flicker" aria-label="Integrity alert" />
                      )}
                      {isActive && <motion.span layoutId="nav-underline" className="absolute inset-x-3 -bottom-[11px] h-[3px] rounded-full bg-tan"
                        transition={{ type: "spring", stiffness: 420, damping: 34 }} />}
                    </>
                  )}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
        <div className="flex shrink-0 items-center gap-2">
          {user ? (
            <>
              <span className="hidden items-center gap-2 rounded-full border border-slate bg-cadet-deep py-1 pl-2.5 pr-3 text-[13px] text-tan-light md:inline-flex">
                <span className="h-2 w-2 rounded-full bg-sage" aria-hidden />
                {sessionLabel(user)}
                <span className="font-mono text-[11px] text-slate-light">({user.username})</span>
              </span>
              <button onClick={async () => { try { await authApi.logout(); } catch { /* the token is dropped either way */ } clear(); nav(loc.pathname); }}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-[13px] font-semibold text-slate-light hover:bg-cadet-light hover:text-tan">
                <LogOut className="h-4 w-4" /><span className="hidden sm:inline">Logout</span>
              </button>
            </>
          ) : (
            <>
              <Link to={`/login?role=app&next=${next}`} aria-label="Operations Desk login" title="Operations Desk" className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate px-2.5 text-[13px] font-semibold text-slate-mist hover:border-tan hover:text-tan">
                <KeyRound className="h-3.5 w-3.5" /><span className="hidden lg:inline">Operations Desk</span>
              </Link>
              <Link to={`/login?role=admin&next=${next}`} aria-label="System Admin login" title="System Admin" className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-brick px-2.5 text-[13px] font-semibold text-[#e5a3a7] hover:bg-mortuum">
                <ShieldAlert className="h-3.5 w-3.5" /><span className="hidden lg:inline">System Admin</span>
              </Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
