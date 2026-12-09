import { useCallback, useEffect, useRef, useState } from "react";

// Load data once and, if interval is given, poll it while the tab is visible.
// interval may be a function of the last data (to poll faster while pending).
export function usePoll(loader, deps, interval) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  const loaderRef = useRef(loader);
  loaderRef.current = loader;
  const dataRef = useRef(null);
  const seq = useRef(0);

  const reload = useCallback(async () => {
    const mine = ++seq.current;
    try {
      const d = await loaderRef.current();
      if (mine !== seq.current) return d;
      dataRef.current = d;
      setData(d);
      setError(null);
      return d;
    } catch (e) {
      if (mine === seq.current) setError(e);
      return null;
    } finally {
      if (mine === seq.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    let timer;
    let stopped = false;
    setLoading(true);
    dataRef.current = null;
    setData(null);
    const tick = async () => {
      if (document.visibilityState === "visible") await reload();
      if (stopped || !interval) return;
      const ms = typeof interval === "function" ? interval(dataRef.current) : interval;
      timer = setTimeout(tick, ms);
    };
    tick();
    const onVis = () => { if (document.visibilityState === "visible") reload(); };
    document.addEventListener("visibilitychange", onVis);
    return () => { stopped = true; clearTimeout(timer); document.removeEventListener("visibilitychange", onVis); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  return { data, error, loading, reload, setData };
}

// Run one action (a POST) with busy / error / result state.
export function useAction(fn) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [result, setResult] = useState(null);
  const run = useCallback(async (...args) => {
    setBusy(true);
    setError(null);
    try {
      const r = await fn(...args);
      setResult(r);
      return r;
    } catch (e) {
      setError(e);
      setResult(null);
      return null;
    } finally {
      setBusy(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const reset = useCallback(() => { setError(null); setResult(null); }, []);
  return { run, busy, error, result, reset };
}
