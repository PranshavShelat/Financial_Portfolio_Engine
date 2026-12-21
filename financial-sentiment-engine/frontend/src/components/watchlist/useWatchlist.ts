"use client";
// Watchlist data: the list (GET /api/watchlist), per-row bars for the day change and market state (GET /api/chart),
// the latest graded headline per ticker (GET /api/sentiments) and whether the model is up (GET /health).
// Adding and removing use the existing toggle (POST /api/watchlist), optimistically.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, ApiError, isAbort } from "@/lib/api";
import { loadBars } from "@/lib/market";
import type { WatchItem } from "@/lib/types";
import type { RowBars, SentimentRowV2 } from "./quote";

export type Row = WatchItem & { adding?: boolean };
export type ListLoad = { status: "loading" } | { status: "ready" } | { status: "error"; error: ApiError };
/** Missing entry: loading. `gen` says which refresh it belongs to. */
export type BarsState = ({ status: "ready"; bars: RowBars } | { status: "error" }) & { gen: number };
export type SentimentLoad = { status: "loading" | "ready" | "error"; byTicker: Record<string, SentimentRowV2> };

export const tickerKey = (t: string) => t.trim().toUpperCase();
const toApiError = (e: unknown) => (e instanceof ApiError ? e : new ApiError("Something went wrong. Try again.", "http"));
const POLL_MS = 60_000;
const MAX_PARALLEL = 4;

/** Asks for exactly the state we want. An older API ignores `action` and toggles: then flip again if it differed. */
async function ensure(ticker: string, name: string, want: "added" | "removed") {
  const action = want === "added" ? "add" : "remove";
  const res = await api.toggleWatchlist(ticker, name, action);
  if (res.status !== want) await api.toggleWatchlist(ticker, name, action);
}

export function useWatchlist() {
  const [rows, setRows] = useState<Row[]>([]);
  const [load, setLoad] = useState<ListLoad>({ status: "loading" });
  const [refreshError, setRefreshError] = useState<ApiError | null>(null);
  const [bars, setBars] = useState<Record<string, BarsState>>({});
  const [gen, setGen] = useState(0);
  const [sentiments, setSentiments] = useState<SentimentLoad>({ status: "loading", byTicker: {} });
  const [ollama, setOllama] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const [now, setNow] = useState(() => new Date());

  // Optimistic changes in flight: a refetch that lands meanwhile must not undo them.
  const pendingAdds = useRef(new Map<string, Row>());
  const pendingRemoves = useRef(new Set<string>());
  const inflight = useRef(new Map<string, number>());
  const life = useRef<AbortController | null>(null);

  const fetchList = useCallback(async (signal?: AbortSignal) => {
    try {
      const list = await api.watchlist(signal);
      const seen = new Set(list.map((r) => tickerKey(r.ticker)));
      const next: Row[] = list.filter((r) => !pendingRemoves.current.has(tickerKey(r.ticker)));
      for (const [k, r] of pendingAdds.current) if (!seen.has(k)) next.push(r);
      setRows(next);
      setLoad({ status: "ready" });
      setRefreshError(null);
      setNow(new Date());
    } catch (e) {
      if (isAbort(e)) return;
      const err = toApiError(e);
      // A failed background refresh keeps the loaded table and says so above it.
      setLoad((l) => (l.status === "ready" ? l : { status: "error", error: err }));
      setRefreshError(err);
    }
  }, []);

  const fetchSide = useCallback((signal?: AbortSignal) => Promise.allSettled([api.sentiments(signal), api.health(signal)]).then(([s, h]) => {
    if (signal?.aborted) return;
    if (s.status === "fulfilled" && Array.isArray(s.value)) {
      const byTicker: Record<string, SentimentRowV2> = {};
      for (const r of s.value as SentimentRowV2[]) if (r?.asset_symbol) byTicker[tickerKey(r.asset_symbol)] = r;
      setSentiments({ status: "ready", byTicker });
    } else {
      setSentiments((p) => ({ status: Object.keys(p.byTicker).length ? "ready" : "error", byTicker: p.byTicker }));
    }
    setOllama(h.status === "fulfilled" ? (h.value.ollama ?? null) : null);
  }), []);

  // First load, and one AbortController for everything this screen starts.
  useEffect(() => {
    const ctrl = new AbortController();
    life.current = ctrl;
    fetchList(ctrl.signal);
    fetchSide(ctrl.signal);
    return () => ctrl.abort();
  }, [fetchList, fetchSide]);

  // Bars for every ticker that has none for the current refresh, a few at a time.
  const tickers = useMemo(() => rows.map((r) => tickerKey(r.ticker)), [rows]);
  useEffect(() => {
    const todo = tickers.filter((t) => (!(t in bars) || bars[t].gen < gen) && inflight.current.get(t) !== gen);
    if (!todo.length) return;
    todo.forEach((t) => inflight.current.set(t, gen));
    const signal = life.current?.signal;
    let i = 0;
    const worker = async () => {
      while (i < todo.length) {
        const t = todo[i++];
        let state: BarsState;
        try {
          const [daily, intraday] = await Promise.all([loadBars(t, "1mo", { signal }), loadBars(t, "1d", { signal })]);
          state = daily.length || intraday.length ? { status: "ready", bars: { daily, intraday }, gen } : { status: "error", gen };
        } catch {
          state = { status: "error", gen };
        }
        if (inflight.current.get(t) === gen) inflight.current.delete(t);
        if (signal?.aborted) return;
        // Keep good bars when a background refresh of them fails.
        setBars((b) => ({ ...b, [t]: state.status === "error" && b[t]?.status === "ready" ? { ...b[t], gen } : state }));
      }
    };
    for (let n = 0; n < Math.min(MAX_PARALLEL, todo.length); n++) worker();
  }, [tickers, bars, gen]);

  /** Reload everything: list, bars, sentiment and model status. */
  const refresh = useCallback(async () => {
    setRefreshing(true);
    const signal = life.current?.signal;
    await Promise.all([fetchList(signal), fetchSide(signal)]);
    setGen((g) => g + 1);
    if (!signal?.aborted) setRefreshing(false);
  }, [fetchList, fetchSide]);

  const retry = useCallback(() => {
    setLoad({ status: "loading" });
    setBars({});
    return refresh();
  }, [refresh]);

  /** Fetch one row's bars again (its price falls back to the latest bar when the quote has none). */
  const retryRow = useCallback((ticker: string) => {
    setBars((b) => { const n = { ...b }; delete n[tickerKey(ticker)]; return n; });
  }, []);

  // Keep prices fresh while a market is open and the tab is visible. The API caches quotes for 60 s.
  const anyOpen = useRef(false);
  const setAnyOpen = useCallback((open: boolean) => { anyOpen.current = open; }, []);
  useEffect(() => {
    const id = setInterval(() => {
      setNow(new Date());
      if (anyOpen.current && document.visibilityState === "visible") refresh();
    }, POLL_MS);
    return () => clearInterval(id);
  }, [refresh]);

  const mark = useCallback((t: string, on: boolean) => {
    setBusy((s) => { const n = new Set(s); if (on) n.add(t); else n.delete(t); return n; });
  }, []);

  const add = useCallback(async (symbol: string, name: string): Promise<"added" | "exists"> => {
    const t = tickerKey(symbol);
    if (rows.some((r) => tickerKey(r.ticker) === t)) return "exists";
    const row: Row = { id: -Date.now(), ticker: t, name: name || t, price: null, change_percent: null, currency: "USD", adding: true };
    pendingAdds.current.set(t, row);
    setRows((rs) => [...rs, row]);
    mark(t, true);
    try {
      await ensure(t, row.name, "added");
      pendingAdds.current.delete(t);
      setRows((rs) => rs.map((r) => (tickerKey(r.ticker) === t ? { ...r, adding: false } : r)));
      // The list answer has the quote (price, change, currency) for the new row.
      await fetchList(life.current?.signal);
      return "added";
    } catch (e) {
      pendingAdds.current.delete(t);
      setRows((rs) => rs.filter((r) => tickerKey(r.ticker) !== t));
      throw toApiError(e);
    } finally {
      mark(t, false);
    }
  }, [rows, fetchList, mark]);

  /** Removes a row now (sending the ticker exactly as stored); resolves with an undo that puts it back in the same place. */
  const remove = useCallback(async (ticker: string): Promise<() => Promise<void>> => {
    const t = tickerKey(ticker);
    const index = rows.findIndex((r) => tickerKey(r.ticker) === t);
    if (index < 0) return async () => {};
    const row = { ...rows[index], adding: false };
    pendingRemoves.current.add(t);
    setRows((rs) => rs.filter((r) => tickerKey(r.ticker) !== t));
    mark(t, true);
    const putBack = () => setRows((rs) => (rs.some((r) => tickerKey(r.ticker) === t) ? rs : [...rs.slice(0, index), row, ...rs.slice(index)]));
    try {
      await ensure(row.ticker, row.name, "removed");
    } catch (e) {
      putBack();
      throw toApiError(e);
    } finally {
      pendingRemoves.current.delete(t);
      mark(t, false);
    }
    return async () => {
      pendingAdds.current.set(t, row);
      putBack();
      mark(t, true);
      try {
        await ensure(row.ticker, row.name, "added");
      } catch (e) {
        setRows((rs) => rs.filter((r) => tickerKey(r.ticker) !== t));
        throw toApiError(e);
      } finally {
        pendingAdds.current.delete(t);
        mark(t, false);
      }
    };
  }, [rows, mark]);

  return { rows, load, refreshError, bars, sentiments, ollama, refreshing, busy, now, refresh, retry, retryRow, add, remove, setAnyOpen };
}
