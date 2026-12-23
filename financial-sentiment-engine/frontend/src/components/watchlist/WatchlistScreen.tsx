"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { Plus, Star } from "lucide-react";
import { Button, EmptyState, ErrorState, LoadingText, PageHeader, Panel, compareBy, useToast } from "@/components/ui";
import { useRequireAuth } from "@/lib/auth";
import type { Suggestion } from "@/lib/types";
import { QuickAdd } from "./QuickAdd";
import { rowQuote, sentimentSortKey, sentimentView } from "./quote";
import { SummaryLine, marketsOf } from "./SummaryLine";
import { tickerKey, useWatchlist, type Row } from "./useWatchlist";
import { SkeletonTable, WatchlistTable, type Sort, type SortKey, type ViewRow } from "./WatchlistTable";

const TITLE = "Watchlist";
const DESCRIPTION = "Price, today’s change and the latest graded headline for every stock you follow.";

/** Signed-out visitors go to /login and come back here afterwards. */
export function WatchlistScreen() {
  const auth = useRequireAuth();
  if (auth.status !== "signed-in") {
    return (
      <div className="space-y-6">
        <PageHeader title={TITLE} description={DESCRIPTION} />
        <Panel><SkeletonTable rows={4} /><LoadingText>Checking your session…</LoadingText></Panel>
      </div>
    );
  }
  return <Watchlist />;
}

function Watchlist() {
  const wl = useWatchlist();
  const toast = useToast();
  const inputRef = useRef<HTMLInputElement>(null);
  const [sort, setSort] = useState<Sort>(null);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());

  const view: ViewRow[] = useMemo(() => wl.rows.map((row) => {
    const key = tickerKey(row.ticker);
    const bars = wl.bars[key];
    return {
      key,
      row,
      bars,
      quote: rowQuote(row, bars?.status === "ready" ? bars.bars : null, wl.now),
      sentiment: wl.sentiments.status === "loading" ? "loading" : sentimentView(wl.sentiments.byTicker[key], wl.sentiments.status === "error"),
    };
  }), [wl.rows, wl.bars, wl.now, wl.sentiments]);

  const sorted = useMemo(() => {
    if (!sort) return view;
    const get: Record<SortKey, (v: ViewRow) => number | string | null | undefined> = {
      symbol: (v) => v.row.ticker,
      price: (v) => v.quote.price,
      change: (v) => v.quote.dayChange?.abs,
      pct: (v) => v.quote.dayChange?.pct,
      sentiment: (v) => (v.sentiment === "loading" ? null : sentimentSortKey(v.sentiment)),
    };
    return [...view].sort(compareBy(get[sort.key], sort.dir));
  }, [view, sort]);

  // Poll only while a market on the list is open.
  const { setAnyOpen } = wl;
  const anyOpen = marketsOf(view).some((m) => m.state.status === "open");
  useEffect(() => { setAnyOpen(anyOpen); }, [anyOpen, setAnyOpen]);

  const have = useMemo(() => new Set(view.map((v) => v.key)), [view]);

  const onSort = (k: SortKey) => setSort((s) => {
    const first = k === "symbol" ? "asc" : "desc";
    if (s?.key !== k) return { key: k, dir: first };
    if (s.dir === first) return { key: k, dir: first === "asc" ? "desc" : "asc" };
    return null; // third click: back to list order
  });

  const onToggle = (k: string) => setExpanded((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });

  const onAdd = async (s: Suggestion) => {
    const sym = s.symbol.toUpperCase();
    try {
      const res = await wl.add(sym, s.name);
      if (res === "exists") toast({ title: `${sym} is already on your watchlist`, tone: "info" });
      else toast({ title: `Added ${sym} to your watchlist`, description: "Its sentiment is graded within about 5 minutes.", tone: "success" });
    } catch (e) {
      toast({ title: `Couldn’t add ${sym}`, description: e instanceof Error ? e.message : undefined, tone: "error" });
    }
  };

  const onRemove = async (row: Row) => {
    const sym = row.ticker;
    // The row (and the focused button) goes away: move focus to the next row's remove button, or the one above,
    // or the add field when the list is now empty.
    const i = sorted.findIndex((v) => v.row === row);
    const next = i < 0 ? undefined : sorted[i + 1] ?? sorted[i - 1];
    const nextBtn = next && [...document.querySelectorAll<HTMLButtonElement>(`button[aria-label="${CSS.escape(`Remove ${next.row.ticker} from watchlist`)}"]`)]
      .find((b) => !b.disabled && b.getClientRects().length > 0);
    (nextBtn ?? inputRef.current)?.focus();
    try {
      const undo = await wl.remove(sym);
      toast({
        title: `Removed ${sym} from your watchlist`,
        tone: "info",
        action: {
          label: "Undo",
          onClick: () => {
            undo().then(
              () => toast({ title: `${sym} is back on your watchlist`, tone: "success" }),
              (e) => toast({ title: `Couldn’t put ${sym} back`, description: e instanceof Error ? e.message : undefined, tone: "error" }),
            );
          },
        },
      });
    } catch (e) {
      toast({ title: `Couldn’t remove ${sym}`, description: e instanceof Error ? e.message : undefined, tone: "error" });
    }
  };

  const ready = wl.load.status === "ready";
  const priced = view.filter((v) => !v.row.adding);
  const allPricesFailed = ready && priced.length > 0 && priced.every((v) => v.quote.price == null && v.bars?.status === "error");

  return (
    <div className="space-y-5">
      <PageHeader
        title={TITLE}
        description={DESCRIPTION}
        actions={wl.load.status !== "error" ? <QuickAdd have={have} onAdd={onAdd} inputRef={inputRef} /> : undefined}
      />

      {ready && view.length > 0 && <SummaryLine rows={view} ollama={wl.ollama} refreshing={wl.refreshing} onRefresh={wl.refresh} />}

      {ready && wl.refreshError && view.length > 0 && (
        <ErrorState variant="inline" title="Couldn’t refresh your watchlist." description={wl.refreshError.message} onRetry={wl.refresh} retrying={wl.refreshing} />
      )}
      {allPricesFailed && !wl.refreshError && (
        <ErrorState variant="inline" title="Prices didn’t load." description="The price service didn’t answer for any stock on your list." onRetry={wl.refresh} retrying={wl.refreshing} />
      )}

      <Panel className="overflow-hidden" aria-label="Watchlist">
        {wl.load.status === "loading" ? (
          <><SkeletonTable /><LoadingText>Loading your watchlist…</LoadingText></>
        ) : wl.load.status === "error" ? (
          <ErrorState title="Couldn’t load your watchlist" description={wl.load.error.message} onRetry={wl.retry} retrying={wl.refreshing} />
        ) : view.length === 0 ? (
          <EmptyState
            icon={<Star />}
            title="Your watchlist is empty"
            description="Add the stocks you want to follow to see their price, today’s change and the latest news sentiment in one place."
            action={<Button onClick={() => inputRef.current?.focus()}><Plus className="size-4" aria-hidden />Add a stock</Button>}
          />
        ) : (
          <WatchlistTable
            rows={sorted}
            sort={sort}
            onSort={onSort}
            expanded={expanded}
            onToggle={onToggle}
            busy={wl.busy}
            onRemove={onRemove}
            onRetryRow={wl.retryRow}
          />
        )}
      </Panel>
    </div>
  );
}
