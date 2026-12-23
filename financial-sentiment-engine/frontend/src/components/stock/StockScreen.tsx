"use client";
// The stock page: header with quick actions, then a bento of tiles (price and chart, sentiment summary, key stats,
// headlines, document Q&A). Prices and headlines load independently, so one failing never hides the other.
import { useEffect, useState } from "react";
import { Badge, Skeleton } from "@/components/ui";
import { ApiError } from "@/lib/api";
import { HttpError, StockNotFoundError, type Period } from "@/lib/market";
import { AddPositionButton } from "./AddPositionDialog";
import { DocumentsTile } from "./DocumentsTile";
import { exchangeName, isIndex } from "./exchanges";
import { HeadlinesTile } from "./HeadlinesTile";
import { PriceTile } from "./PriceTile";
import { SentimentTile } from "./SentimentTile";
import { StatsTile } from "./StatsTile";
import { StockNotFound } from "./StockNotFound";
import { useBars, useExchange, useHeadlines, useOverview, useYear } from "./useStock";
import { WatchButton } from "./WatchButton";

function priceError(e: unknown): string | null {
  if (!e) return null;
  if (e instanceof ApiError) return e.message;
  if (e instanceof HttpError) return `The price service answered with an error (${e.status}).`;
  if (e instanceof TypeError) return "Can't reach the price service. Check that the API is running.";
  return "The price service didn't answer.";
}

export function StockScreen({ symbol }: { symbol: string }) {
  const overview = useOverview(symbol);
  const [periodFor, setPeriodFor] = useState<{ symbol: string; period: Period }>({ symbol, period: "1d" });
  const period = periodFor.symbol === symbol ? periodFor.period : "1d";
  const data = overview.data;
  const bars = useBars(symbol, period, data);
  const year = useYear(symbol, !!data);
  const headlines = useHeadlines(symbol);
  // Key stats use the same year of closes as the 1Y chart. When that chart loads after the year request failed
  // (say after its "Try again"), load the stats' copy again too; it comes from the chart's cache.
  const yearFailed = !!year.error, { reload: reloadYear } = year;
  const yearChart = period === "1y" && bars.bars.length > 0 ? bars.bars : null;
  useEffect(() => { if (yearChart && yearFailed) reloadYear(); }, [yearChart, yearFailed, reloadYear]);
  const exchange = exchangeName(useExchange(symbol));

  if (overview.error instanceof StockNotFoundError) return <StockNotFound symbol={symbol} />;
  const failed = data ? null : priceError(overview.error);

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted">
            <span className="max-w-full truncate rounded-sm border border-border bg-surface-2 px-1.5 py-0.5 font-semibold text-text">{symbol}</span>
            {exchange && <span>{exchange}</span>}
            {data && <><span aria-hidden className="text-subtle">·</span><span>{data.currency}</span></>}
            {isIndex(symbol) && <Badge>Index</Badge>}
          </p>
          {data ? (
            <h1 className="mt-2 truncate text-2xl font-semibold tracking-tight text-text sm:text-3xl">{data.name}</h1>
          ) : failed ? (
            <h1 className="mt-2 truncate text-2xl font-semibold tracking-tight text-text sm:text-3xl">{symbol}</h1>
          ) : (
            <>
              <h1 className="sr-only">{symbol}</h1>
              <Skeleton className="mt-2 h-8 w-64 max-w-full" />
            </>
          )}
        </div>
        {(data || failed) && (
          <div className="flex flex-wrap gap-2">
            <WatchButton symbol={symbol} name={data?.name ?? symbol} />
            {!isIndex(symbol) && <AddPositionButton symbol={symbol} currency={data?.currency ?? "USD"} price={data?.price ?? null} session={data?.latestSession ?? null} />}
          </div>
        )}
      </header>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-12 lg:gap-5">
        <PriceTile
          className="md:col-span-2 lg:col-span-8 lg:row-span-2"
          symbol={symbol}
          overview={data}
          failed={failed}
          retrying={overview.loading}
          onRetry={overview.reload}
          period={period}
          onPeriodChange={(p) => setPeriodFor({ symbol, period: p })}
          bars={bars}
        />
        <SentimentTile className="lg:col-span-4" data={headlines.data} loading={headlines.loading} failed={!!headlines.error && !headlines.data} />
        {failed ? (
          <StatsUnavailable className="lg:col-span-4" />
        ) : (
          <StatsTile className="lg:col-span-4" symbol={symbol} overview={data} year={year.data} yearLoading={year.loading} />
        )}
        <HeadlinesTile className="md:col-span-2 lg:col-span-7" symbol={symbol} data={headlines.data} loading={headlines.loading} error={headlines.error} onRetry={headlines.reload} />
        <DocumentsTile className="md:col-span-2 lg:col-span-5" symbol={symbol} />
      </div>
    </div>
  );
}

function StatsUnavailable({ className }: { className?: string }) {
  return (
    <section aria-label="Key stats" className={`rounded-lg border border-dashed border-border p-4 sm:p-5 ${className ?? ""}`}>
      <h2 className="text-sm font-semibold text-text">Key stats</h2>
      <p className="mt-2 text-sm text-muted">Shown once prices load.</p>
    </section>
  );
}
