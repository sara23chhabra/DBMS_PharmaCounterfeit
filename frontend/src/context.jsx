import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { get, post, setToken, getToken } from "./api";
import { usePoll } from "./hooks";

/* ---------------- session (who is logged in) ---------------- */
const SessionCtx = createContext(null);

export function SessionProvider({ children }) {
  const [user, setUser] = useState(null);
  const [checked, setChecked] = useState(false);

  useEffect(() => {
    if (!getToken()) { setChecked(true); return; }
    get("/api/auth/me")
      .then((r) => setUser(r.user))
      .catch(() => setToken(null))
      .finally(() => setChecked(true));
  }, []);

  const login = useCallback(async (body) => {
    const r = await post("/api/auth/login", body);
    setToken(r.token);
    setUser(r.user);
    return r.user;
  }, []);

  const logout = useCallback(async () => {
    try { await post("/api/auth/logout"); } catch { /* token may already be gone */ }
    setToken(null);
    setUser(null);
  }, []);

  const value = useMemo(() => ({ user, checked, login, logout }), [user, checked, login, logout]);
  return <SessionCtx.Provider value={value}>{children}</SessionCtx.Provider>;
}
export const useSession = () => useContext(SessionCtx);

/* ---------------- integrity (shared by every page) ---------------- */
// Polls the backend's integrity report. Pages never hide a warning on their own:
// it only clears when this report says passed === true.
const IntegrityCtx = createContext(null);

export function IntegrityProvider({ children }) {
  const poll = usePoll(() => get("/api/integrity/status"), [], 5000);
  const value = useMemo(() => ({
    report: poll.data,
    error: poll.error,
    refresh: poll.reload,
    // a tamper / revert response carries a fresh report: use it immediately
    accept: (integrity) => { if (integrity) poll.setData(integrity); },
  }), [poll.data, poll.error, poll.reload, poll.setData]);
  return <IntegrityCtx.Provider value={value}>{children}</IntegrityCtx.Provider>;
}
export const useIntegrity = () => useContext(IntegrityCtx);

/* ---------------- toasts ---------------- */
const ToastCtx = createContext(() => {});

export function ToastProvider({ children }) {
  const [items, setItems] = useState([]);
  const id = useRef(0);
  const push = useCallback((text, kind = "") => {
    const n = ++id.current;
    setItems((xs) => [...xs, { n, text, kind }]);
    setTimeout(() => setItems((xs) => xs.filter((x) => x.n !== n)), 4200);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {items.map((t) => <div key={t.n} className={`toast ${t.kind}`}>{t.text}</div>)}
      </div>
    </ToastCtx.Provider>
  );
}
export const useToast = () => useContext(ToastCtx);
