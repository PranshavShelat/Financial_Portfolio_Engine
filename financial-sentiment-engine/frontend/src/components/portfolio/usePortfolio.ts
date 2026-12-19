"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ApiError, api, isAbort } from "@/lib/api";
import { exchangeFor, loadBars, marketState, sessionDate, type MarketState } from "@/lib/market";
import type { PortfolioItem } from "@/lib/types";

const toApiError = (e: unknown) => (e instanceof ApiError ? e : new ApiError(e instanceof Error ? e.message : "Something went wrong.", "http"));

/** Keeps only rows we can use; numbers that arrive as strings are read as numbers, anything else becomes null. */
function clean(rows: unknown): PortfolioItem[] {
  if (!Array.isArray(rows)) throw new ApiError("The server sent an unexpected answer for your portfolio.", "http");
  const num = (v: unknown) => (typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN);
  const orNull = (v: unknown) => { const n = num(v); return Number.isFinite(n) ? n : null; };
  return rows.flatMap((r: Partial<PortfolioItem>) => {
    const shares = num(r?.shares), cost = num(r?.purchase_price);
    if (typeof r?.id !== "number" || !r.ticker || !Number.isFinite(shares) || !Number.isFinite(cost)) return [];
    return [{
      id: r.id, ticker: String(r.ticker), name: r.name ? String(r.name) : String(r.ticker), shares, purchase_price: cost,
      purchase_date: String(r.purchase_date ?? ""), current_price: orNull(r.current_price), previous_close: orNull(r.previous_close),
      currency: typeof r.currency === "string" ? r.currency : "",
    }];
  });
}

/**
 * GET /api/portfolio. `error` is the last failed load (kept next to the old data on a failed refresh, so a refresh
 * failure is shown instead of silently keeping stale numbers).
 */
export function usePortfolio(enabled: boolean) {
  const [data, setData] = useState<{ items: PortfolioItem[]; at: number } | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    if (!enabled) return;
    const ctrl = new AbortController();
    api.portfolio(ctrl.signal)
      .then((rows) => { setData({ items: clean(rows), at: Date.now() }); setError(null); })
      .catch((e) => { if (!isAbort(e)) setError(toApiError(e)); })
      .finally(() => { if (!ctrl.signal.aborted) setRefreshing(false); });
    return () => ctrl.abort();
  }, [enabled, nonce]);

  const reload = useCallback(() => { setRefreshing(true); setNonce((n) => n + 1); }, []);
  return { items: data?.items ?? null, updatedAt: data?.at ?? null, error, refreshing, reload };
}

export interface ExchangeStatus {
  key: string;
  /** "US market", "Indian market". */
  name: string;
  state: MarketState;
  /** The latest session date ("YYYY-MM-DD") of the exchange, from its 1D bars. */
  latestSession: string | null;
}

const exchangeKey = (symbol: string) => exchangeFor(symbol).timeZone;
const EXCHANGE_NAME: Record<string, string> = { "America/New_York": "US market", "Asia/Kolkata": "Indian market" };

/**
 * Open or closed per exchange, from today's 5-minute bars of one held symbol per exchange (GET /api/chart/{t}?period=1d).
 * Symbols that trade around the clock (crypto, FX, futures) make no open/closed claim and are skipped.
 */
export function useMarketStatus(tickers: string[], refreshKey: number | null) {
  const reps = useMemo(() => {
    const m = new Map<string, string>();
    for (const t of tickers) {
      if (!exchangeFor(t).session) continue;
      const k = exchangeKey(t);
      if (!m.has(k)) m.set(k, t);
    }
    return [...m.entries()].sort();
  }, [tickers]);
  const repsKey = reps.map(([k, t]) => `${k}=${t}`).join("|");
  const [result, setResult] = useState<{ key: string; list: ExchangeStatus[] }>({ key: "", list: [] });

  useEffect(() => {
    if (!reps.length) return;
    const ctrl = new AbortController();
    Promise.all(reps.map(async ([key, symbol]): Promise<ExchangeStatus | null> => {
      try {
        const bars = await loadBars(symbol, "1d", { signal: ctrl.signal });
        const last = bars[bars.length - 1]?.Date;
        return { key, name: EXCHANGE_NAME[key] ?? "Market", state: marketState(symbol, last, new Date(), 5), latestSession: last ? sessionDate(last) : null };
      } catch {
        return null; // no claim either way when the bars can't be loaded
      }
    })).then((list) => { if (!ctrl.signal.aborted) setResult({ key: repsKey, list: list.filter((x): x is ExchangeStatus => x != null) }); });
    return () => ctrl.abort();
    // refreshKey: re-check whenever the portfolio reloads (a market can open or close in between).
  }, [reps, repsKey, refreshKey]);

  const list = useMemo(() => (result.key === repsKey ? result.list : []), [result, repsKey]);
  const forTicker = useCallback((t: string) => list.find((s) => s.key === exchangeKey(t)) ?? null, [list]);
  return { list, forTicker };
}
