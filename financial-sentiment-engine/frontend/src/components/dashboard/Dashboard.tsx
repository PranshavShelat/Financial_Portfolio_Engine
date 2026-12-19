"use client";
// Dashboard / Live Market Pulse: summary tiles, then the feed of graded headlines (one per tracked asset).
import { useMemo } from "react";
import { AlertTriangle, Newspaper, RotateCw } from "lucide-react";
import { Button, EmptyState, ErrorState, LoadingText, PageHeader, Panel, Skeleton } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { formatDateTime, parseDate, relativeTime } from "@/lib/format";
import { Feed } from "./Feed";
import { summarise } from "./model";
import { CoverageTile, ModelTile, SplitTile, TopCallTile } from "./tiles";
import { POLL_MS, usePulse, type PulseState } from "./usePulse";
import { WatchlistTile } from "./WatchlistTile";

/** How often the worker (worker/main.py) scrapes and grades news. */
const WORKER_MINUTES = 5;

export function Dashboard() {
  const pulse = usePulse();
  const { rows, error, health, model, checkedAt, okAt, refreshing, refresh } = pulse;
  const auth = useAuth();
  const summary = useMemo(() => (rows ? summarise(rows) : null), [rows]);
  const now = checkedAt ?? 0;
  const dbDown = health && health !== "failed" && health.db === "disconnected";

  let body: React.ReactNode;
  if (!rows && error) {
    body = <Panel><ErrorState title="Couldn't load the market pulse" description={error} onRetry={refresh} retrying={refreshing} /></Panel>;
  } else if (!rows || !summary) {
    body = <LoadingSkeleton />;
  } else if (rows.length === 0) {
    body = dbDown ? (
      <Panel><ErrorState title="The database isn't answering" description="The API is up, but it can't read the saved grades right now." onRetry={refresh} retrying={refreshing} /></Panel>
    ) : (
      <Panel><EmptyState icon={<Newspaper />} title="No headlines yet"
        description={`The worker grades news every ${WORKER_MINUTES} min. New headlines show up here on their own.`} /></Panel>
    );
  } else {
    body = (
      <>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-12">
          <SplitTile s={summary} className="col-span-2 lg:col-span-5" />
          <TopCallTile s={summary} now={now} className="col-span-2 sm:col-span-1 lg:col-span-4" />
          <div className="col-span-2 grid grid-cols-2 gap-3 sm:col-span-1 sm:grid-cols-1 lg:col-span-3">
            <CoverageTile s={summary} />
            <ModelTile model={model} health={health} />
          </div>
          {auth.status === "signed-in" && <WatchlistTile key={auth.token} className="col-span-2 lg:col-span-12" />}
        </div>
        <Feed rows={rows} now={now} />
      </>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Live Market Pulse"
        description="The latest news for each tracked asset, graded bullish, neutral or bearish by Llama 3."
        actions={<Freshness pulse={pulse} lastGradedAt={summary?.lastGradedAt ?? null} />}
        className="mb-2"
      />
      {model === "unreachable" && <ModelBanner />}
      {rows && error && (
        <ErrorState variant="inline" title="Couldn't refresh." description={`${error} Showing what loaded ${relativeTime(okAt, checkedAt ?? undefined)}.`}
          onRetry={refresh} retrying={refreshing} />
      )}
      {body}
    </div>
  );
}

/** "Last updated 2 min ago" (newest grade), the polling cadence, and a manual refresh. */
function Freshness({ pulse, lastGradedAt }: { pulse: PulseState; lastGradedAt: string | null }) {
  const { checkedAt, refreshing, refresh } = pulse;
  return (
    <div className="flex items-center gap-3">
      {checkedAt != null && (
        <p className="text-xs text-subtle">
          {lastGradedAt ? (
            <span className="block text-sm text-muted">
              Last updated <time dateTime={parseDate(lastGradedAt)?.toISOString()} title={formatDateTime(lastGradedAt)}>{relativeTime(lastGradedAt, checkedAt)}</time>
            </span>
          ) : null}
          Checks for new grades every <span className="num">{POLL_MS / 1000}</span> s
        </p>
      )}
      <Button variant="secondary" size="sm" onClick={refresh} loading={refreshing && checkedAt != null} aria-label="Refresh now">
        {!(refreshing && checkedAt != null) && <RotateCw className="size-3.5" aria-hidden />}Refresh
      </Button>
    </div>
  );
}

function ModelBanner() {
  return (
    <div role="status" className="flex items-start gap-3 rounded-md border border-border bg-surface px-3 py-2.5 text-sm">
      <AlertTriangle className="mt-0.5 size-4 shrink-0 text-loss" aria-hidden />
      <p className="min-w-0">
        <span className="font-medium text-text">Model offline, sentiment not graded.</span>{" "}
        <span className="text-muted">Ollama isn&apos;t answering, so new headlines are saved without a grade until it&apos;s back. Grades already saved are still shown.</span>
      </p>
    </div>
  );
}

function LoadingSkeleton() {
  return (
    <>
      <LoadingText>Loading the market pulse…</LoadingText>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-12" aria-hidden>
        <Skeleton className="col-span-2 h-40 rounded-lg lg:col-span-5" />
        <Skeleton className="col-span-2 h-40 rounded-lg sm:col-span-1 lg:col-span-4" />
        <div className="col-span-2 grid grid-cols-2 gap-3 sm:col-span-1 sm:grid-cols-1 lg:col-span-3">
          <Skeleton className="h-[4.75rem] rounded-lg" /><Skeleton className="h-[4.75rem] rounded-lg" />
        </div>
      </div>
      <Panel aria-hidden>
        <div className="border-b border-border px-4 py-3"><Skeleton className="h-4 w-40" /><Skeleton className="mt-2 h-3 w-72 max-w-full" /></div>
        <div className="border-b border-border px-4 py-3"><Skeleton className="h-8 w-80 max-w-full" /></div>
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-2 border-b border-border px-4 py-3 last:border-0 sm:grid-cols-[7.5rem_minmax(0,1fr)_auto] lg:grid-cols-[9rem_minmax(0,1fr)_auto]">
            <Skeleton className="h-4 w-20" />
            <div className="col-span-2 row-start-2 sm:col-span-1 sm:col-start-2 sm:row-start-1"><Skeleton className="h-4 w-full" /><Skeleton className="mt-2 h-3 w-40" /></div>
            <Skeleton className="col-start-2 row-start-1 h-5 w-36 sm:col-start-3" />
          </div>
        ))}
      </Panel>
    </>
  );
}
