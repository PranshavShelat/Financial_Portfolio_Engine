"use client";
// Data for the stock page. Every request goes to an existing endpoint:
//   overview  GET /api/search/{t} + /api/chart/{t}?period=1mo (lib/market loadStockOverview)
//   bars      GET /api/chart/{t}?period=…  (1D and 1M reuse what the overview already loaded)
//   headlines GET /api/search/{t}/sentiments
//   exchange  GET /api/suggestions?q={t}  (the only endpoint that names the exchange)
import { useCallback } from "react";
import { api } from "@/lib/api";
import { loadBars, loadStockOverview, type Bar, type Period, type StockOverview } from "@/lib/market";
import { normaliseHeadlines, type HeadlineSet, type RawSentiments } from "./headlines";
import { useAsync } from "./useAsync";

const POLL_MS = 60_000; // the API caches quotes for 60 s

export function useOverview(symbol: string) {
  const load = useCallback((signal: AbortSignal) => loadStockOverview(symbol, { signal }), [symbol]);
  // While the market is open, refresh every minute so the price (and its flash) stays current.
  return useAsync<StockOverview>(`ov|${symbol}`, load, (d) => (d?.market.status === "open" ? POLL_MS : null));
}

/** Recent answers per symbol and period, so switching back and forth between periods doesn't refetch. */
const barCache = new Map<string, { at: number; bars: Bar[] }>();
const BAR_TTL = 60_000;

export async function cachedBars(symbol: string, period: Period, signal?: AbortSignal) {
  const k = `${symbol}|${period}`;
  const hit = barCache.get(k);
  if (hit && Date.now() - hit.at < BAR_TTL) return hit.bars;
  const bars = await loadBars(symbol, period, { signal });
  barCache.set(k, { at: Date.now(), bars });
  return bars;
}

/** Bars for the chart. 1D comes with the quote and 1M with the overview's daily closes. */
export function useBars(symbol: string, period: Period, overview: StockOverview | undefined) {
  const reuse = period === "1d" ? overview?.intraday : period === "1mo" && overview && overview.daily.length > 1 ? overview.daily : undefined;
  const key = !overview || reuse ? null : `bars|${symbol}|${period}`;
  const load = useCallback((signal: AbortSignal) => cachedBars(symbol, period, signal), [symbol, period]);
  const res = useAsync<Bar[]>(key, load);
  if (!overview) return { bars: [] as Bar[], loading: true, error: null as unknown, reload: res.reload };
  if (reuse) return { bars: reuse, loading: false, error: null as unknown, reload: res.reload };
  return { bars: res.data ?? [], loading: res.loading, error: res.error, reload: res.reload };
}

/** A year of daily closes for the 52-week range and 1-year change. */
export function useYear(symbol: string, enabled: boolean) {
  const load = useCallback((signal: AbortSignal) => cachedBars(symbol, "1y", signal), [symbol]);
  return useAsync<Bar[]>(enabled ? `year|${symbol}` : null, load);
}

export function useHeadlines(symbol: string) {
  const load = useCallback(
    async (signal: AbortSignal) => normaliseHeadlines((await api.tickerSentiments(symbol, signal)) as unknown as RawSentiments),
    [symbol],
  );
  return useAsync<HeadlineSet>(`hl|${symbol}`, load);
}

/** The exchange code from Yahoo's search, when it lists this exact symbol. Failures just mean no exchange label. */
export function useExchange(symbol: string) {
  const load = useCallback(async (signal: AbortSignal) => {
    try {
      const list = await api.suggestions(symbol, signal);
      return list.find((s) => s.symbol.toUpperCase() === symbol.toUpperCase())?.exchange || null;
    } catch {
      return null;
    }
  }, [symbol]);
  return useAsync<string | null>(`ex|${symbol}`, load).data ?? null;
}

