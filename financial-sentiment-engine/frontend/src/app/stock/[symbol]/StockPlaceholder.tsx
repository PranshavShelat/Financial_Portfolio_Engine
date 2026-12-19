"use client";
// Placeholder until the stock detail screen is rebuilt: keeps the old deep-dive card (chart, graded headlines,
// article summaries, document Q&A) working at its own URL.
import { useCallback, useEffect, useState } from "react";
import { ErrorState, Skeleton } from "@/components/ui";
import { StockDetailCard } from "@/components/StockDetailCard";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type { TickerSnapshot, WatchItem } from "@/lib/types";

export function StockPlaceholder({ symbol }: { symbol: string }) {
  const { token } = useAuth();
  const [data, setData] = useState<TickerSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [watch, setWatch] = useState<WatchItem[]>([]);
  const load = useCallback(async () => {
    try { setData(await api.ticker(symbol)); setError(null); } catch (e) { setError(e instanceof Error ? e.message : "Failed to load"); }
  }, [symbol]);
  const loadWatch = useCallback(async () => { try { setWatch(await api.watchlist()); } catch { /* signed out */ } }, []);
  useEffect(() => { const t = setTimeout(load, 0); return () => clearTimeout(t); }, [load]);
  useEffect(() => { if (!token) return; const t = setTimeout(loadWatch, 0); return () => clearTimeout(t); }, [token, loadWatch]);
  if (error) return <ErrorState title={`Couldn't load ${symbol}`} description={error} onRetry={load} />;
  if (!data) return <Skeleton className="h-96" />;
  return <StockDetailCard data={data} token={token} isWatchlisted={watch.some((w) => w.ticker === data.symbol)} onWatchlistChange={loadWatch} />;
}
