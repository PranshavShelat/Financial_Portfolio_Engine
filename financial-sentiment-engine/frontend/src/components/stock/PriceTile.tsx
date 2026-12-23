"use client";
// The big tile: price readout (follows the chart crosshair), today's change, market state, period switcher, chart.
import { useMemo, useState } from "react";
import { Clock } from "lucide-react";
import { cn, Delta, ErrorState, Panel, Price, Skeleton } from "@/components/ui";
import { formatMoney } from "@/lib/format";
import { PERIODS, exchangeFor, periodChange, type Bar, type MarketState, type Period, type StockOverview } from "@/lib/market";
import { PeriodSwitcher, PriceChart, type ChartPoint } from "./PriceChart";
import { formatBarTime } from "./chartFormat";

export type BarsState = { bars: Bar[]; loading: boolean; error: unknown; reload: () => void };

export function PriceTile({ symbol, overview, failed, retrying, onRetry, period, onPeriodChange, bars, className }: {
  symbol: string;
  overview: StockOverview | undefined;
  /** The quote failed to load (not "unknown symbol": that is its own page). */
  failed: string | null;
  retrying: boolean;
  onRetry: () => void;
  period: Period;
  onPeriodChange: (p: Period) => void;
  bars: BarsState;
  className?: string;
}) {
  const [point, setPoint] = useState<ChartPoint | null>(null);
  // 1D ends at the quote, so the chart's change agrees with the price and change above it (an exchange's
  // 5-minute bars can lag its quote, as on NSE). The last bar is the one in progress, so its close is the latest price.
  const live = period === "1d" ? overview?.price ?? null : null;
  const chartBars = useMemo(() => {
    const b = bars.bars;
    if (live == null || !b.length || b[b.length - 1].Close === live) return b;
    return [...b.slice(0, -1), { ...b[b.length - 1], Close: live }];
  }, [bars.bars, live]);

  if (failed) {
    return (
      <Panel aria-label={`${symbol} price`} className={cn("flex min-h-[420px] items-center justify-center", className)}>
        <ErrorState title="Prices failed to load" onRetry={onRetry} retrying={retrying}
          description={<>{failed} Headlines below still load on their own.</>} />
      </Panel>
    );
  }

  const zone = exchangeFor(symbol).zoneLabel;
  const hovering = !!point && !!overview;
  const periodLong = PERIODS.find((p) => p.value === period)?.long ?? period;
  const ofPeriod = period !== "1d" && !bars.loading && !bars.error ? periodChange(bars.bars) : null;

  return (
    <Panel aria-label={`${symbol} price and chart`} className={cn("flex min-w-0 flex-col p-4 sm:p-5", className)}>
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
        <div className="min-w-0" aria-live="off">
          {!overview ? (
            <PriceSkeleton />
          ) : (
            <>
              <p className="num h-5 text-sm text-muted">
                {hovering ? formatBarTime(point.date, period, zone) : "Last price"}
              </p>
              <div className="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                {hovering ? (
                  <span className="num text-display font-semibold tracking-tight text-text">{formatMoney(point.close, overview.currency)}</span>
                ) : (
                  <Price value={overview.price} currency={overview.currency} className="text-display font-semibold tracking-tight text-text" />
                )}
                <ChangeLine
                  change={hovering ? point.change : overview.dayChange}
                  currency={overview.currency}
                  label={hovering ? point.changeLabel : "today"}
                />
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
                <MarketPill market={overview.market} />
                {ofPeriod && (
                  <span className="num text-muted">
                    {periodLong} <Delta value={ofPeriod.pct} icon={false} className="ml-1" />
                  </span>
                )}
              </div>
            </>
          )}
        </div>
        <PeriodSwitcher value={period} onChange={onPeriodChange} disabled={!overview} className="max-sm:w-full max-sm:[&>button]:flex-1" />
      </div>

      <PriceChart
        className="mt-4 flex-1"
        symbol={symbol}
        data={chartBars}
        currency={overview?.currency ?? "USD"}
        period={period}
        previousClose={overview?.previousClose}
        loading={!overview || bars.loading}
        error={bars.error ? "The chart service didn't answer for this period." : null}
        onRetry={bars.reload}
        onActivePointChange={setPoint}
        summary={false}
        readout={false}
      />
    </Panel>
  );
}

function ChangeLine({ change, currency, label }: { change: ChartPoint["change"]; currency: string; label: string }) {
  if (!change) return <span className="text-sm text-subtle">No change to show</span>;
  return (
    <span className="num inline-flex flex-wrap items-baseline gap-x-1.5 text-lg">
      <Delta value={change.abs} kind="money" currency={currency} />
      <span className="text-muted">(<Delta value={change.pct} icon={false} />)</span>
      <span className="text-sm text-muted">{label}</span>
    </span>
  );
}

function MarketPill({ market }: { market: MarketState }) {
  const open = market.status === "open";
  const word = market.status === "open" ? "Market open" : market.status === "closed" ? "Market closed" : null;
  return (
    <span className="inline-flex items-center gap-2 rounded-full border border-border bg-surface-2 px-2.5 py-1 text-xs text-muted">
      {word ? (
        <span className="relative flex size-2" aria-hidden>
          {open && <span className="absolute inline-flex size-full animate-ping rounded-full bg-accent opacity-60 motion-reduce:hidden" />}
          <span className={cn("relative inline-flex size-2 rounded-full", open ? "bg-accent" : "bg-subtle")} />
        </span>
      ) : (
        <Clock className="size-3.5" aria-hidden />
      )}
      <span>
        {word && <span className="font-medium text-text">{word}</span>}
        {market.asOfLabel ? <span className="num">{word ? " · as of " : "As of "}{market.asOfLabel}</span> : !word && market.label}
      </span>
    </span>
  );
}

function PriceSkeleton() {
  return (
    <div aria-hidden>
      <Skeleton className="h-4 w-20" />
      <div className="mt-2 flex items-end gap-3">
        <Skeleton className="h-11 w-48" />
        <Skeleton className="mb-1 h-5 w-36" />
      </div>
      <Skeleton className="mt-4 h-6 w-64 rounded-full" />
    </div>
  );
}
