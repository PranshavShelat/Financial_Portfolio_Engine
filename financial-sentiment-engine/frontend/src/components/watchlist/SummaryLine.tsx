import { Clock, RotateCw } from "lucide-react";
import { Badge, IconButton, cn } from "@/components/ui";
import { exchangeFor, type MarketState } from "@/lib/market";
import type { ViewRow } from "./WatchlistTable";

const REGION: Record<string, string> = { ET: "US", IST: "India" };

/** One market state per exchange on the list (open wins over closed, as the freshest). */
export function marketsOf(rows: ViewRow[]): { region: string; state: MarketState }[] {
  const by = new Map<string, MarketState>();
  for (const { row, quote } of rows) {
    const ex = exchangeFor(row.ticker);
    if (!ex.session || !quote.market || quote.market.status === "asOf") continue;
    const prev = by.get(ex.zoneLabel);
    if (!prev || (prev.status !== "open" && quote.market.status === "open")) by.set(ex.zoneLabel, quote.market);
  }
  return [...by].map(([zone, state]) => ({ region: REGION[zone] ?? zone, state }));
}

/** "6 stocks · 5 up, 1 down today · US market closed · as of Dec 18, 4:00 PM ET" and the refresh button. */
export function SummaryLine({ rows, ollama, refreshing, onRefresh }: {
  rows: ViewRow[];
  ollama: string | null;
  refreshing: boolean;
  onRefresh: () => void;
}) {
  const n = rows.length;
  let up = 0, down = 0, flat = 0, unknown = 0;
  for (const r of rows) {
    const d = r.quote.dayChange?.direction;
    if (d === "up") up++; else if (d === "down") down++; else if (d === "flat") flat++; else unknown++;
  }
  const loading = rows.some((r) => !r.bars && !r.row.adding);
  const markets = marketsOf(rows);
  const parts = [`${up} up`, `${down} down`, flat ? `${flat} unchanged` : null].filter(Boolean).join(", ");

  return (
    <div className="flex items-start gap-3 text-sm text-muted">
      <div className="flex min-w-0 flex-1 flex-col gap-1 sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-4">
        <span>
          <span className="font-medium text-text">{n} {n === 1 ? "stock" : "stocks"}</span>
          <span aria-hidden className="mx-1.5 text-subtle">·</span>
          {unknown === n
            ? <span>{loading ? "Loading prices…" : "No prices yet"}</span>
            : <span className="num">{parts} today</span>}
          {unknown > 0 && unknown < n && !loading && <span className="text-subtle"> ({unknown} without a price)</span>}
        </span>
        {markets.map(({ region, state }) => (
          <span key={region} className="inline-flex items-start gap-1.5 sm:items-center">
            <Clock className="mt-0.5 size-3.5 shrink-0 text-subtle sm:mt-0" aria-hidden />
            <span>
              <span className={cn(state.status === "open" && "font-medium text-text")}>{region} market {state.status}</span>
              {state.status === "closed" && state.asOfLabel && <> <span className="whitespace-nowrap text-subtle">· as of {state.asOfLabel}</span></>}
            </span>
          </span>
        ))}
        {ollama === "unreachable" && <span><Badge>Model offline, new headlines aren’t graded</Badge></span>}
      </div>
      <IconButton size="sm" label="Refresh prices" onClick={onRefresh} disabled={refreshing} className="-my-1.5 shrink-0">
        <RotateCw className={cn("size-4", refreshing && "animate-spin")} aria-hidden />
      </IconButton>
    </div>
  );
}
