"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Plus, RotateCw, Wallet } from "lucide-react";
import { Badge, Button, EmptyState, ErrorState, IconButton, PageHeader, Panel, PanelHeader, useToast } from "@/components/ui";
import { useRequireAuth } from "@/lib/auth";
import { formatDate, formatNumber, relativeTime } from "@/lib/format";
import { AddHoldingDialog } from "./AddHoldingDialog";
import { DeleteDialog } from "./DeleteDialog";
import { HoldingsTable, type HoldingActions, type Sort, type SortKey } from "./HoldingsTable";
import { buildHoldings, groupByCurrency } from "./model";
import { PortfolioSkeleton } from "./PortfolioSkeleton";
import { SellDialog, type LotTarget } from "./SellDialog";
import { SummaryBento } from "./SummaryBento";
import { useMarketStatus, usePortfolio, type ExchangeStatus } from "./usePortfolio";

type DialogState = { kind: "add"; ticker?: string } | { kind: "sell"; target: LotTarget } | { kind: "delete"; target: LotTarget } | null;

const REFRESH_MS = 60_000;

const shown = (e: HTMLElement) => e.isConnected && e.getClientRects().length > 0;
/** Where focus should go after a sell or delete: the row's own Actions button, or the rows after it, then before it. */
type FocusPlan = { origin: HTMLElement; others: HTMLElement[] };
function planFocus(): FocusPlan | null {
  const origin = document.activeElement;
  if (!(origin instanceof HTMLElement) || origin === document.body) return null;
  const all = [...(origin.closest("table")?.querySelectorAll<HTMLElement>("[aria-haspopup=menu]") ?? [])].filter(shown);
  const i = all.indexOf(origin);
  return { origin, others: i < 0 ? [] : [...all.slice(i + 1), ...all.slice(0, i).reverse()] };
}

/** Ticks every 30 s so "Updated 2 min ago" stays true. */
function useNow(ms = 30_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), ms); return () => clearInterval(t); }, [ms]);
  return now;
}

function MarketBadge({ s }: { s: ExchangeStatus }) {
  const open = s.state.status === "open";
  return (
    <Badge className="gap-1.5 px-2 py-1">
      <span aria-hidden className={open ? "size-1.5 rounded-full bg-text" : "size-1.5 rounded-full border border-subtle"} />
      {s.name} {open ? "open" : "closed"}{s.state.asOfLabel ? <span className="font-normal text-subtle"> · prices as of {s.state.asOfLabel}</span> : null}
    </Badge>
  );
}

export function PortfolioScreen() {
  const auth = useRequireAuth();
  const toast = useToast();
  const { items, updatedAt, error, refreshing, reload } = usePortfolio(auth.status === "signed-in");
  const tickers = useMemo(() => [...new Set((items ?? []).map((i) => i.ticker))], [items]);
  const market = useMarketStatus(tickers, updatedAt);
  const holdings = useMemo(() => buildHoldings(items ?? [], (t) => market.forTicker(t)?.latestSession ?? null), [items, market]);
  const groups = useMemo(() => groupByCurrency(holdings), [holdings]);
  const [sort, setSort] = useState<Sort>({ key: "value", dir: "desc" });
  const [dialog, setDialog] = useState<DialogState>(null);
  const now = useNow();
  const anyOpen = market.list.some((s) => s.state.status === "open");

  // While a market is open and the tab is visible, refresh prices every minute (the API caches quotes for 60 s).
  useEffect(() => {
    if (!anyOpen) return;
    const t = setInterval(() => { if (document.visibilityState === "visible") reload(); }, REFRESH_MS);
    return () => clearInterval(t);
  }, [anyOpen, reload]);

  const onSort = (key: SortKey) => setSort((s) => (s.key === key ? { key, dir: s.dir === "asc" ? "desc" : "asc" } : { key, dir: key === "symbol" ? "asc" : "desc" }));
  const close = useCallback(() => setDialog(null), []);
  // A sold-out or deleted row unmounts with the button that opened the dialog, so the browser can't return focus to it.
  const focusPlan = useRef<FocusPlan | null>(null);
  const settle = useRef<(FocusPlan & { removed: boolean; items: typeof items; error: typeof error }) | null>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const afterChange = (removed: boolean) => {
    settle.current = focusPlan.current && { ...focusPlan.current, removed, items, error };
    reload();
  };
  useEffect(() => {
    const p = settle.current;
    if (!p || (items === p.items && error === p.error)) return;
    settle.current = null;
    // Wait for the removed row's exit animation, then focus the same row, the next one, or "Add holding".
    setTimeout(() => {
      const a = document.activeElement;
      if (a && a !== document.body && a !== p.origin && a.isConnected) return; // focus already moved on
      const target = (!p.removed && shown(p.origin) ? p.origin : p.others.find(shown)) ?? addRef.current;
      target?.focus();
    }, 250);
  }, [items, error]);
  const actions: HoldingActions = {
    onAddLot: (h) => setDialog({ kind: "add", ticker: h.ticker }),
    onSell: (holding, lot) => { focusPlan.current = planFocus(); setDialog({ kind: "sell", target: { holding, lot } }); },
    onDelete: (holding, lot) => { focusPlan.current = planFocus(); setDialog({ kind: "delete", target: { holding, lot } }); },
  };
  const currencyFor = useCallback((t: string) => holdings.find((h) => h.ticker === t)?.currency ?? null, [holdings]);

  const unpriced = holdings.filter((h) => h.price == null);
  const inferred = holdings.filter((h) => h.currencyInferred);
  const lots = holdings.reduce((n, h) => n + h.lots.length, 0);
  const loading = auth.status !== "signed-in" || (items == null && !error);
  const addButton = <Button ref={addRef} onClick={() => setDialog({ kind: "add" })}><Plus className="size-4" aria-hidden />Add holding</Button>;

  let body: React.ReactNode;
  if (loading) body = <PortfolioSkeleton />;
  else if (items == null) {
    body = (
      <Panel>
        <ErrorState title="Couldn't load your portfolio" description={error?.message} onRetry={reload} retrying={refreshing} />
      </Panel>
    );
  } else if (!holdings.length) {
    body = (
      <Panel>
        <EmptyState icon={<Wallet />} title="No holdings yet"
          description="Add a stock you own: how many shares, the day you bought them and the price you paid. Its value and profit or loss show up here."
          action={addButton} />
      </Panel>
    );
  } else {
    body = (
      <div className="flex flex-col gap-6">
        {(error || unpriced.length > 0) && (
          <div className="flex flex-col gap-2">
            {error && (
              <ErrorState variant="inline" title="Couldn't refresh your portfolio." onRetry={reload} retrying={refreshing}
                description={`${error.message} The numbers below are from ${updatedAt ? relativeTime(updatedAt, now) : "the last update"}.`} />
            )}
            {unpriced.length > 0 && (
              <ErrorState variant="inline" onRetry={reload} retrying={refreshing}
                title={unpriced.length === holdings.length ? "Prices didn't load." : `No price for ${unpriced.map((h) => h.ticker).join(", ")}.`}
                description={`Price, value and profit/loss show as unavailable; cost basis is still counted.${inferred.length ? ` ${inferred.map((h) => h.ticker).join(", ")} ${inferred.length === 1 ? "is" : "are"} shown in ${[...new Set(inferred.map((h) => h.currency))].join(", ")} from the exchange suffix.` : ""}`} />
            )}
          </div>
        )}
        <section aria-labelledby="pf-summary">
          <h2 id="pf-summary" className="sr-only">Summary</h2>
          <SummaryBento groups={groups} statusFor={market.forTicker} />
        </section>
        {groups.map((g) => {
          const title = groups.length > 1 ? `${g.currency} holdings` : "Holdings";
          return (
            <Panel key={g.currency} aria-labelledby={`pf-h-${g.currency}`}>
              <PanelHeader id={`pf-h-${g.currency}`} title={title}
                description={`${g.holdings.length} ${g.holdings.length === 1 ? "holding" : "holdings"} · amounts in ${g.currency}`} />
              <HoldingsTable group={g} title={title} sort={sort} onSort={onSort} actions={actions} />
            </Panel>
          );
        })}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Portfolio"
        description={holdings.length ? `${holdings.length} ${holdings.length === 1 ? "holding" : "holdings"} · ${formatNumber(lots)} ${lots === 1 ? "lot" : "lots"}` : "What you own, what it's worth and how it's done."}
        actions={!loading && items != null ? (
          <>
            {updatedAt && <span className="text-xs text-subtle" title={new Date(updatedAt).toLocaleString()}>Updated {relativeTime(updatedAt, now)}</span>}
            <IconButton label="Refresh prices" variant="outline" onClick={reload} disabled={refreshing}>
              <RotateCw className={refreshing ? "size-4 animate-spin" : "size-4"} aria-hidden />
            </IconButton>
            {holdings.length > 0 && addButton}
          </>
        ) : undefined}
      />
      {market.list.length > 0 && holdings.length > 0 && (
        <div className="-mt-3 flex flex-wrap gap-2" aria-label="Market status" role="group">
          {market.list.map((s) => <MarketBadge key={s.key} s={s} />)}
        </div>
      )}
      {body}

      <AddHoldingDialog
        open={dialog?.kind === "add"} onClose={close} initialTicker={dialog?.kind === "add" ? dialog.ticker : undefined} currencyFor={currencyFor}
        onAdded={({ ticker, shares }) => { toast({ tone: "success", title: `Added ${formatNumber(shares)} ${ticker}`, description: "Your portfolio is updating." }); reload(); }}
      />
      <SellDialog
        target={dialog?.kind === "sell" ? dialog.target : null} onClose={close}
        onDone={(r) => {
          if (!("gone" in r)) toast({ tone: "success", title: `Sold ${formatNumber(r.shares)} ${r.ticker}`, description: r.removed ? "That lot is now empty and was removed." : undefined });
          if ("gone" in r) reload(); else afterChange(r.removed);
        }}
      />
      <DeleteDialog
        target={dialog?.kind === "delete" ? dialog.target : null} onClose={close}
        onDone={(r) => {
          if (!("gone" in r)) toast({ tone: "success", title: `Deleted ${r.ticker} lot`, description: `Bought ${formatDate(r.date)}.` });
          if ("gone" in r) reload(); else afterChange(true);
        }}
      />
    </div>
  );
}
