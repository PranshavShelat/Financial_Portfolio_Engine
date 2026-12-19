"use client";
// The stock's recent headlines, each graded by Llama 3 (GET /api/search/{t}/sentiments), with an optional
// article summary (POST /api/summarize) in a dialog.
import { useEffect, useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { CloudOff, ExternalLink, FileText, Newspaper } from "lucide-react";
import { Button, EmptyState, ErrorState, LoadingText, SentimentBadge, Skeleton } from "@/components/ui";
import { formatDateTime, parseDate, relativeTime } from "@/lib/format";
import type { Headline, HeadlineSet } from "./headlines";
import { SummaryDialog } from "./SummaryDialog";
import { Tile } from "./Tile";

function useMinuteClock() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(id);
  }, []);
  return now;
}

export function HeadlinesTile({ symbol, data, loading, error, onRetry, className }: {
  symbol: string;
  data: HeadlineSet | undefined;
  loading: boolean;
  error: unknown;
  onRetry: () => void;
  className?: string;
}) {
  const [reading, setReading] = useState<Headline | null>(null);
  const now = useMinuteClock();
  const count = data && !data.noNews ? data.items.length : null;
  const offline = data?.modelAvailable === false;

  return (
    <Tile
      title="Headlines"
      note={count != null ? <><span className="num">{count}</span> latest from Yahoo Finance, graded one by one</> : "Latest from Yahoo Finance, graded one by one"}
      className={className}
      flush
    >
      {!data && loading ? (
        <div className="px-4 sm:px-5">
          <LoadingText>Loading headlines</LoadingText>
          <p className="mb-3 text-sm text-muted">Fetching headlines and grading them with Llama 3. This can take up to half a minute.</p>
          <ul className="divide-y divide-border" aria-hidden>
            {[0, 1, 2, 3, 4].map((i) => (
              <li key={i} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex-1"><Skeleton className="h-4 w-11/12" /><Skeleton className="mt-2 h-3 w-40" /></div>
                <Skeleton className="h-6 w-36" />
              </li>
            ))}
          </ul>
        </div>
      ) : error && !data ? (
        <ErrorState title="Headlines failed to load" description="The news service didn't answer. Check that the API is running, then try again." onRetry={onRetry} retrying={loading} />
      ) : !data || data.noNews ? (
        <EmptyState icon={<Newspaper />} title="No headlines yet" description={`Yahoo Finance has no recent news for ${symbol}. Check back later.`} />
      ) : (
        <>
          {offline && (
            <p role="status" className="mx-4 mb-2 flex items-start gap-2 rounded-md border border-border bg-surface-2 px-3 py-2 text-sm text-muted sm:mx-5">
              <CloudOff className="mt-0.5 size-4 shrink-0" aria-hidden />
              <span><span className="font-medium text-text">Model offline, sentiment not graded.</span> Headlines are listed without a grade.</span>
            </p>
          )}
          <HeadlineList items={data.items} offline={offline} now={now} onSummarize={offline ? null : setReading} />
        </>
      )}
      <SummaryDialog headline={reading} onClose={() => setReading(null)} />
    </Tile>
  );
}

function HeadlineList({ items, offline, now, onSummarize }: { items: Headline[]; offline: boolean; now: number; onSummarize: ((h: Headline) => void) | null }) {
  const reduce = useReducedMotion();
  return (
    <ul className="divide-y divide-border border-t border-border">
      {items.map((h, i) => (
        <motion.li
          key={h.key}
          initial={reduce ? false : { opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.25, delay: Math.min(i, 8) * 0.04, ease: "easeOut" }}
          className="grid gap-x-4 gap-y-2 px-4 py-3 transition-colors hover:bg-surface-2/50 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:px-5"
        >
          <div className="min-w-0">
            {h.url ? (
              <a href={h.url} target="_blank" rel="noopener noreferrer" className="group text-sm font-medium leading-snug text-text hover:text-accent">
                {h.headline}
                <ExternalLink className="ml-1 inline size-3.5 align-[-2px] text-subtle group-hover:text-accent" aria-hidden />
                <span className="sr-only"> (opens in a new tab)</span>
              </a>
            ) : (
              <p className="text-sm font-medium leading-snug text-text">{h.headline}</p>
            )}
            <p className="mt-1 text-xs text-subtle">
              {h.provider ?? "Unknown source"}
              {h.publishedAt && parseDate(h.publishedAt) && (
                <> · <time dateTime={h.publishedAt} title={formatDateTime(h.publishedAt)}>{relativeTime(h.publishedAt, now)}</time></>
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 sm:justify-end">
            {h.grade ? (
              <SentimentBadge label={h.grade.label} score={h.grade.score} size="sm" />
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-sm border border-dashed border-border px-1.5 py-0.5 text-xs text-muted"
                title={offline ? "Llama 3 was unreachable when these headlines were fetched" : "The model's answer for this headline couldn't be read"}>
                {offline ? "Not graded: model offline" : "Not graded"}
              </span>
            )}
            {h.url && onSummarize && (
              <Button variant="ghost" size="sm" className="-my-1 h-7 px-2 text-xs" onClick={() => onSummarize(h)} aria-label={`Summarize: ${h.headline}`}>
                <FileText className="size-3.5" aria-hidden />Summary
              </Button>
            )}
          </div>
        </motion.li>
      ))}
    </ul>
  );
}
