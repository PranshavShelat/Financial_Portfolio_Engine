"use client";
// Unknown symbol: say so plainly and offer Yahoo's closest matches (GET /api/suggestions).
import Link from "next/link";
import { SearchX } from "lucide-react";
import { ButtonLink, EmptyState, Panel, Skeleton } from "@/components/ui";
import { shortSymbol, stockHref, useSuggestions } from "@/components/shell";
import { exchangeName } from "./exchanges";

export function StockNotFound({ symbol }: { symbol: string }) {
  const { items, status } = useSuggestions(symbol, 0);
  const matches = items.filter((s) => s.symbol.toUpperCase() !== symbol).slice(0, 5);
  return (
    <Panel className="mx-auto max-w-xl [overflow-wrap:anywhere]">
      <h1 className="sr-only">{shortSymbol(symbol)}: not found</h1>
      <EmptyState
        icon={<SearchX />}
        title={`No stock found for “${shortSymbol(symbol)}”`}
        description="Yahoo Finance has no prices for this symbol. Check the spelling, or include the exchange suffix, like RELIANCE.NS for NSE."
        action={<ButtonLink variant="secondary" href="/">Back to dashboard</ButtonLink>}
      />
      {(status === "loading" || matches.length > 0) && (
        <div className="border-t border-border px-4 py-4 sm:px-6">
          <h2 className="text-xs font-medium text-muted">Did you mean</h2>
          {status === "loading" ? (
            <div className="mt-2 flex flex-col gap-2" aria-hidden>{[0, 1, 2].map((i) => <Skeleton key={i} className="h-10" />)}</div>
          ) : (
            <ul className="mt-2 flex flex-col gap-1">
              {matches.map((s) => (
                <li key={s.symbol}>
                  <Link href={stockHref(s.symbol)} className="flex items-center justify-between gap-3 rounded-md px-3 py-2 transition-colors hover:bg-surface-2">
                    <span className="min-w-0">
                      <span className="font-semibold text-text">{s.symbol}</span>
                      <span className="ml-2 truncate text-sm text-muted">{s.name}</span>
                    </span>
                    {s.exchange && <span className="shrink-0 text-xs text-subtle">{exchangeName(s.exchange)}</span>}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Panel>
  );
}
