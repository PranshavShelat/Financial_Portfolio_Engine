"use client";
// The signed-in user's watchlist with prices (kept from the old dashboard's watchlist strip). Loaded once per visit,
// like before; hidden when the watchlist is empty.
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { Delta, ErrorState, Price, Skeleton } from "@/components/ui";
import { stockHref } from "@/components/shell";
import { api, isAbort } from "@/lib/api";
import type { WatchItem } from "@/lib/types";
import { Tile } from "./tiles";

const MAX = 6;

export function WatchlistTile({ className }: { className?: string }) {
  const [items, setItems] = useState<WatchItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [retrying, setRetrying] = useState(false);

  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const data = await api.watchlist(signal);
      setItems(Array.isArray(data) ? data : []);
      setError(null);
    } catch (e) {
      if (!isAbort(e)) setError(e instanceof Error ? e.message : "Couldn't load your watchlist.");
    } finally {
      setRetrying(false);
    }
  }, []);

  useEffect(() => {
    const ctrl = new AbortController();
    const t = setTimeout(() => load(ctrl.signal), 0);
    return () => { clearTimeout(t); ctrl.abort(); };
  }, [load]);

  if (items && items.length === 0) return null;

  return (
    <Tile title="Your watchlist" className={className}>
      {error && !items ? (
        <ErrorState variant="inline" title="Couldn't load your watchlist." description={error} retrying={retrying}
          onRetry={() => { setRetrying(true); load(); }} />
      ) : !items ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6" aria-hidden>
          {[0, 1, 2].map((i) => <Skeleton key={i} className="h-12" />)}
        </div>
      ) : (
        <>
          <ul className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3 lg:grid-cols-6">
            {items.slice(0, MAX).map((w) => (
              <li key={w.id} className="min-w-0">
                <Link href={stockHref(w.ticker)} className="group block rounded-sm">
                  <span className="block truncate text-sm font-semibold text-text group-hover:text-accent">{w.ticker}</span>
                  <span className="block truncate text-xs text-subtle">{w.name}</span>
                  <span className="mt-1 flex flex-wrap items-baseline gap-x-2 text-sm">
                    <Price value={w.price} currency={w.currency} flash={false} className="text-text" />
                    {w.change_percent != null && <Delta value={w.change_percent} icon={false} className="text-xs" />}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          <Link href="/watchlist" className="inline-flex w-fit items-center gap-1 text-xs font-medium text-accent hover:underline">
            {items.length > MAX ? <>View all <span className="num">{items.length}</span></> : "Open watchlist"}
            <ChevronRight className="size-3.5" aria-hidden />
          </Link>
        </>
      )}
    </Tile>
  );
}
