"use client";
import { forwardRef, useState } from "react";
import Link from "next/link";
import { motion, useReducedMotion } from "framer-motion";
import { CloudOff, ExternalLink } from "lucide-react";
import { SentimentBadge } from "@/components/ui";
import { stockHref } from "@/components/shell";
import type { PulseRow } from "./model";
import { RowTime } from "./RowTime";

/** Ticker and the old dashboard's name for the core assets. */
function Asset({ row }: { row: PulseRow }) {
  return (
    <div className="min-w-0">
      <Link href={stockHref(row.symbol)} className="block truncate font-semibold text-text hover:text-accent">{row.symbol}</Link>
      {row.name && <span className="block truncate text-xs text-subtle">{row.name}</span>}
    </div>
  );
}

function Grade({ row }: { row: PulseRow }) {
  if (row.status === "offline") {
    return (
      <span
        className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-sm border border-border bg-surface-2 px-1.5 py-0.5 text-xs font-medium text-muted"
        title="The model was unreachable or gave no usable answer when this headline was saved. The worker tries again on its next run."
      >
        <CloudOff className="size-3.5 shrink-0" aria-hidden />Not graded: model offline
      </span>
    );
  }
  return <SentimentBadge label={row.label} score={row.score} size="sm" />;
}

/** Keeps the new-tab icon on the same line as the headline's last word. */
function LastWordWithIcon({ text }: { text: string }) {
  const i = text.lastIndexOf(" ");
  return (
    <>
      {i > 0 && text.slice(0, i + 1)}
      <span className="whitespace-nowrap">
        {i > 0 ? text.slice(i + 1) : text}
        <ExternalLink className="ml-1 inline size-3.5 align-[-2px] text-subtle group-hover:text-text" aria-hidden />
      </span>
    </>
  );
}

const Headline = ({ row }: { row: PulseRow }) =>
  row.url ? (
    <a href={row.url} target="_blank" rel="noopener noreferrer" className="group text-sm text-text hover:underline hover:underline-offset-2">
      <LastWordWithIcon text={row.headline} />
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  ) : <span className="text-sm text-text">{row.headline}</span>;

/** One feed row. Phones: ticker and grade on top, headline below. Wider: ticker | headline | grade. */
export const FeedRow = forwardRef<HTMLLIElement, { row: PulseRow; now: number }>(function FeedRow({ row, now }, ref) {
  const reduce = useReducedMotion();
  // A short highlight when the worker saves a newer grade for this asset (derived during render, like Price).
  const [seen, setSeen] = useState(row.gradedAt);
  const [pulse, setPulse] = useState(0);
  if (row.gradedAt !== seen) { setSeen(row.gradedAt); setPulse((n) => n + 1); }

  const grid = "relative grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-4 gap-y-1.5 px-4 sm:grid-cols-[7.5rem_minmax(0,1fr)_auto] lg:grid-cols-[9rem_minmax(0,1fr)_auto]";
  return (
    <motion.li
      ref={ref}
      layout={reduce ? false : "position"}
      initial={reduce ? false : { opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      exit={reduce ? undefined : { opacity: 0, transition: { duration: 0.12 } }}
      transition={{ duration: 0.2, ease: "easeOut" }}
      className={row.status === "no-news" ? `${grid} py-2.5` : `${grid} py-3`}
    >
      {!reduce && pulse > 0 && (
        <motion.span key={pulse} aria-hidden className="pointer-events-none absolute inset-0 bg-surface-2"
          initial={{ opacity: 1 }} animate={{ opacity: 0 }} transition={{ duration: 1.4, ease: "easeOut" }} />
      )}
      <div className="relative col-start-1 row-start-1"><Asset row={row} /></div>
      {row.status === "no-news" ? (
        <>
          <p className="relative col-start-2 row-start-1 self-center text-right text-sm text-muted sm:text-left">No recent news</p>
          <p className="relative col-span-2 col-start-1 row-start-2 text-xs text-subtle sm:col-span-1 sm:col-start-3 sm:row-start-1 sm:self-center sm:text-right">
            <RowTime row={row} now={now} />
          </p>
        </>
      ) : (
        <>
          <div className="relative col-span-2 col-start-1 row-start-2 min-w-0 sm:col-span-1 sm:col-start-2 sm:row-start-1">
            <Headline row={row} />
            <p className="mt-1 text-xs text-subtle">
              {row.provider ?? "Source not recorded"} · <RowTime row={row} now={now} />
            </p>
          </div>
          <div className="relative col-start-2 row-start-1 justify-self-end sm:col-start-3"><Grade row={row} /></div>
        </>
      )}
    </motion.li>
  );
});
