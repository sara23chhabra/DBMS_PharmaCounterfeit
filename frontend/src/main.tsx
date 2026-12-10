import React, { lazy, Suspense, useEffect } from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter, Route, Routes, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AnimatePresence, MotionConfig, motion } from "framer-motion";
import { Toaster } from "sonner";
import "@fontsource/dm-serif-display/400.css";
import "@fontsource-variable/manrope";
import "@fontsource-variable/jetbrains-mono";
import "@xyflow/react/dist/style.css";
import "./index.css";
import { TopBar } from "@/components/TopBar";
import { authApi } from "@/api/auth";
import { ApiError } from "@/api/client";
import { useSession } from "@/store/session";
import Overview from "@/features/overview/Overview";
import Login from "@/features/auth/Login";
import NotFound from "@/features/overview/NotFound";

const SupplyChain = lazy(() => import("@/features/supply-chain/SupplyChain"));
const Ledger = lazy(() => import("@/features/ledger/Ledger"));
const Verify = lazy(() => import("@/features/verify/Verify"));

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 2000, refetchOnWindowFocus: true, retry: (n, e) => !(e instanceof ApiError && e.status >= 400 && e.status < 500) && n < 2 },
  },
});

/** On load, confirm the stored token is still valid; drop it if not. */
function SessionCheck() {
  const { token, setUser, clear } = useSession();
  useEffect(() => {
    if (!token) return;
    authApi.me().then((r) => setUser(r.user)).catch((e) => { if (e instanceof ApiError && e.status === 401) clear(); });
    // only on first load
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
}

function Page({ children }: { children: React.ReactNode }) {
  return (
    <motion.main initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }}
      transition={{ duration: 0.3, ease: [0.2, 0.7, 0.2, 1] }} className="min-h-[calc(100vh-var(--topbar-h))]">
      {children}
    </motion.main>
  );
}

function Shell() {
  const loc = useLocation();
  useEffect(() => { window.scrollTo(0, 0); }, [loc.pathname]);
  return (
    <>
      <TopBar />
      <AnimatePresence mode="wait">
        <Suspense fallback={<div className="min-h-screen bg-ink" />}>
          <Routes location={loc} key={loc.pathname}>
            <Route path="/" element={<Page><Overview /></Page>} />
            <Route path="/login" element={<Page><Login /></Page>} />
            <Route path="/supply-chain" element={<Page><SupplyChain /></Page>} />
            <Route path="/ledger" element={<Page><Ledger /></Page>} />
            <Route path="/verify" element={<Page><Verify /></Page>} />
            <Route path="*" element={<Page><NotFound /></Page>} />
          </Routes>
        </Suspense>
      </AnimatePresence>
      <Toaster position="bottom-right" toastOptions={{
        classNames: {
          toast: "!bg-cadet !border !border-cadet-light !text-tan-light !font-sans !rounded-xl !shadow-plate",
          success: "!border-sage",
          error: "!bg-mortuum !border-brick !text-parchment",
          description: "!text-slate-mist",
        },
      }} />
    </>
  );
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <MotionConfig reducedMotion="user">
        <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
          <SessionCheck />
          <Shell />
        </BrowserRouter>
      </MotionConfig>
    </QueryClientProvider>
  </React.StrictMode>,
);
