import { useCallback, useEffect, useRef, useState } from "react";
import type { LiveRun, RunsFile, StateResponse } from "./types";
import type { LoopStatus } from "../../shared/loops";

export function useAppState(intervalMs = 5000) {
  const [state, setState] = useState<StateResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/state", { cache: "no-store" });
      const j = (await r.json()) as StateResponse;
      setState(j);
      setError(j.ok ? null : (j as any).error ?? null);
    } catch (e) {
      setError("live API unavailable");
    }
  }, []);
  useEffect(() => {
    load();
    const t = setInterval(load, intervalMs);
    return () => clearInterval(t);
  }, [load, intervalMs]);
  return { state, error, reload: load };
}

export function useRunsFile() {
  const [runs, setRuns] = useState<RunsFile | null>(null);
  useEffect(() => {
    fetch("/runs.json")
      .then((r) => r.json())
      .then(setRuns)
      .catch(() => setRuns({ generatedAt: null, summary: null, runs: [] }));
  }, []);
  return runs;
}

/** Drives one live loop: POST /api/skew, then poll /api/run every 300 ms, timing each leg in the browser. */
export function useLiveLoop(onDone: (r: LiveRun) => void) {
  const [run, setRun] = useState<LiveRun | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; fallback?: boolean; secondsLeft?: number } | null>(null);
  const timer = useRef<number | null>(null);

  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);

  const start = useCallback(async () => {
    setBusy(true);
    setMessage(null);
    const clickedAt = performance.now();
    try {
      const r = await fetch("/api/skew", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
      const j = await r.json().catch(() => ({ ok: false, error: `HTTP ${r.status}` }));
      if (!j.ok) {
        setBusy(false);
        setMessage({ text: j.error ?? "could not send", fallback: !!j.fallback || r.status >= 500, secondsLeft: j.secondsLeft });
        return;
      }
      const live: LiveRun = { id: j.originTx, originTx: j.originTx, source: "live", clickedAt, ms: {}, status: null };
      setRun(live);
      const deadline = clickedAt + 20_000;
      let lasnaFrom: number | undefined;
      let originBlock: number | undefined;
      const tick = async () => {
        try {
          const q = new URLSearchParams({ origin: live.originTx });
          if (lasnaFrom !== undefined) q.set("lasnaFrom", String(lasnaFrom));
          if (originBlock !== undefined) q.set("originBlock", String(originBlock));
          const s = (await (await fetch(`/api/run?${q}`, { cache: "no-store" })).json()) as LoopStatus & { ok: boolean };
          const now = performance.now();
          if (s.ok) {
            if (s.origin && live.ms.origin === undefined) live.ms.origin = Math.round(now - clickedAt);
            if (s.origin) originBlock = s.origin.block;
            if (s.lasnaFrom !== undefined && lasnaFrom === undefined) lasnaFrom = s.lasnaFrom;
            if (s.react && live.ms.react === undefined) {
              live.ms.react = Math.round(now - clickedAt);
              lasnaFrom = Math.max(0, s.react.block - 2);
            }
            if (s.callback && live.ms.callback === undefined) {
              live.ms.callback = Math.round(now - clickedAt);
              if (live.ms.callback === live.ms.react) live.sameTick = true;
            }
            live.status = s;
            setRun({ ...live, ms: { ...live.ms }, sameTick: live.sameTick });
            if (s.done) {
              setBusy(false);
              onDone({ ...live, ms: { ...live.ms }, sameTick: live.sameTick });
              return;
            }
          }
        } catch {
          /* keep polling */
        }
        if (performance.now() > deadline) {
          setBusy(false);
          setMessage({ text: "No callback within 20 s. The loop may still land: check the hashes.", fallback: true });
          return;
        }
        timer.current = window.setTimeout(tick, 150);
      };
      tick();
    } catch {
      setBusy(false);
      setMessage({ text: "live API unavailable", fallback: true });
    }
  }, [onDone]);

  return { run, busy, message, start };
}

export function useNow(ms = 1000) {
  const [now, setNow] = useState(() => Date.now() / 1000);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now() / 1000), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

export function useTheme() {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains("dark"));
  const toggle = useCallback(() => {
    setDark((d) => {
      const next = !d;
      document.documentElement.classList.toggle("dark", next);
      const meta = document.querySelector('meta[name="theme-color"]');
      if (meta) meta.setAttribute("content", next ? "#0E0F0C" : "#FAFAF7");
      try {
        localStorage.setItem("kairos-theme", next ? "dark" : "light");
      } catch {
        /* storage blocked */
      }
      return next;
    });
  }, []);
  return { dark, toggle };
}
