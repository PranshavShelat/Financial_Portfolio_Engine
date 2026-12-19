"use client";
// Placeholder until the dashboard screen is rebuilt: the live feed from /api/sentiments in the new components.
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ErrorState, PageHeader, Panel, SentimentBadge, Skeleton } from "@/components/ui";
import { stockHref } from "@/components/shell";
import { api } from "@/lib/api";
import { relativeTime } from "@/lib/format";
import type { SentimentRow } from "@/lib/types";

export function DashboardPlaceholder() {
  const [rows, setRows] = useState<SentimentRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    try { setRows(await api.sentiments()); setError(null); } catch (e) { setError(e instanceof Error ? e.message : "Failed to load"); }
  }, []);
  useEffect(() => {
    const first = setTimeout(load, 0);
    const t = setInterval(load, 10_000);
    return () => { clearTimeout(first); clearInterval(t); };
  }, [load]);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Live Market Pulse" description="The latest headline for each tracked asset, graded by the model." />
      <Panel>
        {error ? <ErrorState title="Couldn't load the market pulse" description={error} onRetry={load} /> : !rows ? (
          <div className="flex flex-col gap-3 p-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-10" />)}</div>
        ) : (
          <ul className="divide-y divide-border">
            {rows.map((r) => (
              <li key={r.asset_symbol} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-sm">
                <Link href={stockHref(r.asset_symbol)} className="w-28 font-semibold hover:text-accent">{r.asset_symbol}</Link>
                <span className="min-w-0 flex-1 text-text">{r.news_source}</span>
                <SentimentBadge label={r.sentiment_label} score={r.sentiment_score} size="sm" />
                <span className="text-xs text-subtle">{relativeTime(r.created_at)}</span>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}
