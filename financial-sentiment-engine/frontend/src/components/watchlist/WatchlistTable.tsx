"use client";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { RotateCw, X } from "lucide-react";
import { stockHref } from "@/components/shell";
import { Delta, IconButton, Price, Skeleton, TBody, THead, Table, Td, Th, cn, type SortDir } from "@/components/ui";
import type { RowQuote, SentimentView } from "./quote";
import { HeadlineDetail, SentimentCell } from "./SentimentCell";
import type { BarsState, Row } from "./useWatchlist";

export type SortKey = "symbol" | "price" | "change" | "pct" | "sentiment";
export type Sort = { key: SortKey; dir: SortDir } | null;

export type ViewRow = {
  key: string;
  row: Row;
  quote: RowQuote;
  /** undefined while the bars load. */
  bars: BarsState | undefined;
  sentiment: SentimentView | "loading";
};

const COLS = 6;

export function WatchlistTable({ rows, sort, onSort, expanded, onToggle, busy, onRemove, onRetryRow }: {
  rows: ViewRow[];
  sort: Sort;
  onSort: (k: SortKey) => void;
  expanded: ReadonlySet<string>;
  onToggle: (k: string) => void;
  busy: ReadonlySet<string>;
  onRemove: (r: Row) => void;
  onRetryRow: (ticker: string) => void;
}) {
  const reduce = useReducedMotion();
  const router = useRouter();
  const th = (k: SortKey) => ({ sort: sort?.key === k ? sort.dir : null, onSort: () => onSort(k) });
  const anim = reduce
    ? { initial: false as const, animate: { opacity: 1 }, exit: { opacity: 0, transition: { duration: 0 } } }
    : { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0, transition: { duration: 0.15 } }, transition: { duration: 0.2 } };

  return (
    <Table stack>
      <caption className="sr-only">Your watchlist. Column headers sort the table.</caption>
      <THead>
        <tr>
          <Th {...th("symbol")}>Symbol</Th>
          <Th align="right" {...th("price")}>Price</Th>
          <Th align="right" {...th("change")}>Day change</Th>
          <Th align="right" {...th("pct")}>Day %</Th>
          <Th {...th("sentiment")}>Latest sentiment</Th>
          <th scope="col" className="w-px pr-4"><span className="sr-only">Actions</span></th>
        </tr>
      </THead>
      <TBody>
        <AnimatePresence initial={false}>
          {rows.flatMap((v) => {
            const { row, quote, bars } = v;
            const open = expanded.has(v.key) && v.sentiment !== "loading" && (v.sentiment.kind === "graded" || v.sentiment.kind === "offline");
            const detailId = `wl-headline-${v.key}`;
            const loadingPrice = quote.price == null && (row.adding || !bars);
            const remove = (cls?: string) => (
              <IconButton size="sm" label={`Remove ${row.ticker} from watchlist`} onClick={() => onRemove(row)} disabled={busy.has(v.key)} className={cls}>
                <X className="size-4" aria-hidden />
              </IconButton>
            );
            const out = [
              <motion.tr
                key={v.key}
                {...anim}
                onClick={(e) => {
                  if ((e.target as HTMLElement).closest("a,button")) return;
                  router.push(stockHref(row.ticker));
                }}
                className={cn("cursor-pointer transition-colors hover:bg-surface-2/60", row.adding && "bg-accent-soft/50")}
              >
                <Td primary>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <Link href={stockHref(row.ticker)} className="rounded-sm font-semibold text-text hover:underline">{row.ticker}</Link>
                      {row.name && row.name.toUpperCase() !== row.ticker.toUpperCase() && (
                        <p className="max-w-[16rem] truncate text-xs text-muted" title={row.name}>{row.name}</p>
                      )}
                      {row.adding && <p className="text-xs text-subtle" role="status">Adding…</p>}
                    </div>
                    {remove("-mr-2 -mt-1 sm:hidden")}
                  </div>
                </Td>
                <Td align="right" label="Price" title={quote.market?.asOfLabel ? `As of ${quote.market.asOfLabel}` : undefined}>
                  {quote.price != null ? <Price value={quote.price} currency={row.currency} />
                    : loadingPrice ? <Skeleton className="ml-auto h-4 w-16" />
                    : (
                      <span className="inline-flex items-center gap-1 text-muted">
                        Unavailable
                        <IconButton size="sm" label={`Retry price for ${row.ticker}`} onClick={() => onRetryRow(row.ticker)} className="-my-1.5 -mr-1.5">
                          <RotateCw className="size-3.5" aria-hidden />
                        </IconButton>
                      </span>
                    )}
                </Td>
                <Td align="right" label="Day change">
                  {quote.dayChange
                    ? <Delta value={quote.dayChange.direction === "flat" ? 0 : quote.dayChange.abs} kind="money" currency={row.currency} icon={false} />
                    : loadingPrice ? <Skeleton className="ml-auto h-4 w-14" /> : <NotAvailable />}
                </Td>
                <Td align="right" label="Day %">
                  {quote.dayChange
                    ? <Delta value={quote.dayChange.direction === "flat" ? 0 : quote.dayChange.pct} variant="pill" />
                    : loadingPrice ? <Skeleton className="ml-auto h-5 w-16" /> : <NotAvailable />}
                </Td>
                <Td label="Sentiment">
                  <SentimentCell view={v.sentiment} expanded={open} onToggle={() => onToggle(v.key)} detailId={detailId} symbol={row.ticker} />
                </Td>
                <Td className="w-px max-sm:hidden!">{remove()}</Td>
              </motion.tr>,
            ];
            if (open && v.sentiment !== "loading") {
              out.push(
                <motion.tr key={`${v.key}-headline`} {...anim} className="bg-surface-2/40">
                  <td id={detailId} colSpan={COLS} className="px-4 py-3">
                    <HeadlineDetail view={v.sentiment} />
                  </td>
                </motion.tr>,
              );
            }
            return out;
          })}
        </AnimatePresence>
      </TBody>
    </Table>
  );
}

function NotAvailable() {
  return <span className="text-subtle"><span aria-hidden>—</span><span className="sr-only">not available</span></span>;
}

/** Placeholder rows in the same columns while the list loads. */
export function SkeletonTable({ rows = 5 }: { rows?: number }) {
  return (
    <Table stack aria-hidden>
      <THead>
        <tr>
          <Th>Symbol</Th><Th align="right">Price</Th><Th align="right">Day change</Th><Th align="right">Day %</Th><Th>Latest sentiment</Th><th className="w-px" />
        </tr>
      </THead>
      <TBody>
        {Array.from({ length: rows }, (_, i) => (
          <tr key={i}>
            <Td primary><Skeleton className="h-4 w-14" /><Skeleton className="mt-1.5 h-3 w-28" /></Td>
            <Td align="right" label="Price"><Skeleton className="ml-auto h-4 w-16" /></Td>
            <Td align="right" label="Day change"><Skeleton className="ml-auto h-4 w-14" /></Td>
            <Td align="right" label="Day %"><Skeleton className="ml-auto h-5 w-16" /></Td>
            <Td label="Sentiment"><Skeleton className="h-5 w-24" /></Td>
            <Td className="w-px max-sm:hidden!"><Skeleton className="size-8" /></Td>
          </tr>
        ))}
      </TBody>
    </Table>
  );
}
