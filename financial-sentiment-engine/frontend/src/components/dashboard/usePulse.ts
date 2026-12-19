"use client";
// Loads the market pulse (/api/sentiments) and service health (/health) together, then checks again every
// POLL_MS while the tab is visible. One request pair at a time; a new check cancels the one still running.
import { useCallback, useEffect, useRef, useState } from "react";
import { api, isAbort } from "@/lib/api";
import type { Health } from "@/lib/types";
import { normalise, type PulseRow } from "./model";

export const POLL_MS = 30_000;

export type ModelState = "connected" | "unreachable" | "unknown";

export interface PulseState {
  rows: PulseRow[] | null;
  /** Message of the last failed /api/sentiments request; cleared by the next success. */
  error: string | null;
  /** null until /health has answered once; "failed" when it could not be read. */
  health: Health | "failed" | null;
  model: ModelState;
  /** When the last check finished (ms). Also the "now" for relative times, so they move on with each check. */
  checkedAt: number | null;
  /** When /api/sentiments last answered (ms). */
  okAt: number | null;
  refreshing: boolean;
  refresh: () => void;
}

const message = (e: unknown) => (e instanceof Error ? e.message : "Couldn't load the market pulse.");

export function usePulse(): PulseState {
  const [rows, setRows] = useState<PulseRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [health, setHealth] = useState<Health | "failed" | null>(null);
  const [checkedAt, setCheckedAt] = useState<number | null>(null);
  const [okAt, setOkAt] = useState<number | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const inflight = useRef<AbortController | null>(null);
  const last = useRef(0);

  const load = useCallback(async () => {
    inflight.current?.abort();
    const ctrl = new AbortController();
    inflight.current = ctrl;
    setRefreshing(true);
    const [s, h] = await Promise.allSettled([api.sentiments(ctrl.signal), api.health(ctrl.signal)]);
    if (ctrl.signal.aborted) return;
    if (s.status === "fulfilled") {
      try { setRows(normalise(s.value)); setError(null); setOkAt(Date.now()); } catch (e) { setError(message(e)); }
    } else if (!isAbort(s.reason)) setError(message(s.reason));
    if (h.status === "fulfilled") setHealth(h.value);
    else if (!isAbort(h.reason)) setHealth("failed");
    last.current = Date.now();
    setCheckedAt(last.current);
    setRefreshing(false);
    inflight.current = null;
  }, []);

  useEffect(() => {
    const first = setTimeout(load, 0);
    const tick = setInterval(() => { if (!document.hidden) load(); }, POLL_MS);
    // Back on the tab after a while: check right away instead of waiting for the next tick.
    const onVisible = () => { if (!document.hidden && Date.now() - last.current >= POLL_MS) load(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearTimeout(first);
      clearInterval(tick);
      document.removeEventListener("visibilitychange", onVisible);
      inflight.current?.abort();
    };
  }, [load]);

  const o = health && health !== "failed" ? health.ollama : undefined;
  const model: ModelState = o === "connected" ? "connected" : o === "unreachable" ? "unreachable" : "unknown";

  return { rows, error, health, model, checkedAt, okAt, refreshing, refresh: load };
}
