// Portfolio maths, from GET /api/portfolio only. Pure functions, no React.
//
// Rules
// - Money is never added across currencies. Every total is per currency.
// - A missing price is "unavailable", never 0 and never the purchase price. Holdings without a price still count in
//   cost basis but are left out of value, P/L and allocation by value, and the UI names them.
// - Day change is shares × (price − previous close). A lot bought during the latest session is measured from its
//   purchase price instead, since it didn't exist at the previous close.
import type { PortfolioItem } from "@/lib/types";

export type Lot = PortfolioItem & {
  /** The currency used for this lot (see `currencyOf`). */
  currency: string;
  /** True when the API's currency is its default and we inferred the real one from the exchange suffix. */
  currencyInferred: boolean;
};

export interface Holding {
  /** currency + ticker: one ticker is one holding per currency. */
  key: string;
  ticker: string;
  name: string;
  currency: string;
  currencyInferred: boolean;
  lots: Lot[];
  shares: number;
  /** Total cost basis: Σ shares × purchase price. */
  cost: number;
  avgCost: number;
  /** null: price unavailable. */
  price: number | null;
  previousClose: number | null;
  value: number | null;
  pl: number | null;
  plPct: number | null;
  /** Day change in money and the base it is measured from; null when price or previous close is missing. */
  day: { abs: number; base: number } | null;
}

export interface CurrencyGroup {
  currency: string;
  holdings: Holding[];
  /** Cost basis of every holding. */
  cost: number;
  /** Value of the holdings that have a price. */
  value: number;
  /** Cost basis of the holdings that have a price (the base of P/L %). */
  pricedCost: number;
  pl: number | null;
  plPct: number | null;
  /** Holdings with no current price. */
  unpriced: Holding[];
  day: { abs: number; pct: number; excluded: Holding[] } | null;
}

const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const validPrice = (v: unknown): number | null => (finite(v) && v > 0 ? v : null);

/** Currencies implied by the exchange suffix, used only when the API had no price (see below). */
const SUFFIX_CURRENCY: [RegExp, string][] = [[/\.(NS|BO)$/i, "INR"]];

/**
 * The currency of a lot. The API sends the currency it got with the price. When the price lookup fails the backend
 * falls back to "USD" for every symbol, which would label an NSE stock in dollars; in that case only, a known
 * exchange suffix (.NS/.BO → INR) wins.
 */
export function currencyOf(item: Pick<PortfolioItem, "ticker" | "currency" | "current_price">): { currency: string; inferred: boolean } {
  const api = (item.currency || "").trim().toUpperCase();
  if (validPrice(item.current_price) != null && api) return { currency: api, inferred: false };
  for (const [re, cur] of SUFFIX_CURRENCY) if (re.test(item.ticker)) return { currency: cur, inferred: api !== cur };
  return { currency: api || "USD", inferred: !api };
}

/**
 * @param latestSessionFor latest trading session ("YYYY-MM-DD") of a symbol's exchange, when known.
 */
export function buildHoldings(items: PortfolioItem[], latestSessionFor: (ticker: string) => string | null = () => null): Holding[] {
  const map = new Map<string, Lot[]>();
  for (const it of items) {
    const { currency, inferred } = currencyOf(it);
    const lot: Lot = { ...it, currency, currencyInferred: inferred };
    const key = `${currency}:${it.ticker.toUpperCase()}`;
    const list = map.get(key);
    if (list) list.push(lot);
    else map.set(key, [lot]);
  }

  return [...map.entries()].map(([key, lots]) => {
    lots.sort((a, b) => a.purchase_date.localeCompare(b.purchase_date) || a.id - b.id);
    const first = lots[0];
    const shares = lots.reduce((s, l) => s + l.shares, 0);
    const cost = lots.reduce((s, l) => s + l.shares * l.purchase_price, 0);
    // All lots of a ticker share one quote; take the first lot that has one.
    const price = lots.map((l) => validPrice(l.current_price)).find((p) => p != null) ?? null;
    const previousClose = lots.map((l) => validPrice(l.previous_close)).find((p) => p != null) ?? null;
    const value = price != null ? price * shares : null;
    const pl = value != null ? value - cost : null;
    const plPct = pl != null && cost > 0 ? (pl / cost) * 100 : null;

    let day: Holding["day"] = null;
    if (price != null && previousClose != null) {
      const session = latestSessionFor(first.ticker);
      let abs = 0, base = 0;
      for (const l of lots) {
        const bought = session != null && l.purchase_date >= session;
        const from = bought ? l.purchase_price : previousClose;
        abs += l.shares * (price - from);
        base += l.shares * from;
      }
      day = { abs, base };
    }

    return {
      key, ticker: first.ticker.toUpperCase(), name: first.name || first.ticker, currency: first.currency,
      currencyInferred: lots.some((l) => l.currencyInferred),
      lots, shares, cost, avgCost: shares > 0 ? cost / shares : 0, price, previousClose, value, pl, plPct, day,
    };
  });
}

/** Per-currency totals. Groups with more holdings come first; USD first on ties. */
export function groupByCurrency(holdings: Holding[]): CurrencyGroup[] {
  const map = new Map<string, Holding[]>();
  for (const h of holdings) {
    const list = map.get(h.currency);
    if (list) list.push(h);
    else map.set(h.currency, [h]);
  }
  const groups = [...map.entries()].map(([currency, hs]): CurrencyGroup => {
    const priced = hs.filter((h) => h.price != null);
    const unpriced = hs.filter((h) => h.price == null);
    const cost = hs.reduce((s, h) => s + h.cost, 0);
    const value = priced.reduce((s, h) => s + (h.value ?? 0), 0);
    const pricedCost = priced.reduce((s, h) => s + h.cost, 0);
    const pl = priced.length ? value - pricedCost : null;
    const plPct = pl != null && pricedCost > 0 ? (pl / pricedCost) * 100 : null;
    const withDay = hs.filter((h) => h.day != null);
    const dayBase = withDay.reduce((s, h) => s + h.day!.base, 0);
    const dayAbs = withDay.reduce((s, h) => s + h.day!.abs, 0);
    const day = withDay.length && dayBase > 0
      ? { abs: dayAbs, pct: (dayAbs / dayBase) * 100, excluded: hs.filter((h) => h.day == null) }
      : null;
    return { currency, holdings: hs, cost, value, pricedCost, pl, plPct, unpriced, day };
  });
  return groups.sort((a, b) => b.holdings.length - a.holdings.length || (a.currency === "USD" ? -1 : b.currency === "USD" ? 1 : a.currency.localeCompare(b.currency)));
}

/** Best and worst holding by P/L % (a percentage compares across currencies). Needs two priced holdings. */
/**
 * Best and worst holdings by P/L % since purchase: up to `n` each, never the same holding on both lists
 * (with fewer than 2n priced holdings the top half is "best" and the bottom half "worst").
 */
export function extremes(holdings: Holding[], n = 3): { best: Holding[]; worst: Holding[] } | null {
  const priced = holdings.filter((h) => h.plPct != null);
  if (priced.length < 2) return null;
  const sorted = [...priced].sort((a, b) => b.plPct! - a.plPct!);
  const k = Math.min(n, Math.floor(sorted.length / 2));
  return { best: sorted.slice(0, Math.min(n, sorted.length - k)), worst: sorted.slice(-k).reverse() };
}

/** Holdings that moved most today, by the size of the company's own move (up or down). */
export function movers(holdings: Holding[], n = 4): { h: Holding; pct: number }[] {
  return holdings
    .map((h) => ({ h, pct: stockDayPct(h) }))
    .filter((m): m is { h: Holding; pct: number } => m.pct != null)
    .sort((a, b) => Math.abs(b.pct) - Math.abs(a.pct))
    .slice(0, n);
}

export interface Slice {
  key: string; label: string; amount: number; share: number;
  /** The company's own move today, price vs previous close, in %; null when either is missing. "Other" is value-weighted. */
  dayPct: number | null;
}

/** A holding's move today: price vs previous close (the company's change, whatever the lots' purchase dates). */
export const stockDayPct = (h: Holding) =>
  h.price != null && h.previousClose != null ? (h.price / h.previousClose - 1) * 100 : null;

/**
 * Allocation within one currency. By market value when every holding has a price, else by cost basis (said in the UI).
 * More than `max` holdings fold the smallest into "Other".
 */
export function allocation(group: CurrencyGroup, max = 6): { basis: "value" | "cost"; slices: Slice[] } {
  const basis = group.unpriced.length ? "cost" : "value";
  const rows = group.holdings
    .map((h) => ({ key: h.key, label: h.ticker, amount: basis === "value" ? h.value ?? 0 : h.cost, dayPct: stockDayPct(h) }))
    .filter((r) => r.amount > 0)
    .sort((a, b) => b.amount - a.amount);
  const total = rows.reduce((s, r) => s + r.amount, 0);
  if (!total) return { basis, slices: [] };
  let kept = rows;
  if (rows.length > max) {
    const rest = rows.slice(max - 1);
    const known = rest.filter((r) => r.dayPct != null);
    const knownAmt = known.reduce((s, r) => s + r.amount, 0);
    const dayPct = knownAmt ? known.reduce((s, r) => s + r.amount * (r.dayPct as number), 0) / knownAmt : null;
    kept = [...rows.slice(0, max - 1), { key: "other", label: `Other (${rest.length})`, amount: rest.reduce((s, r) => s + r.amount, 0), dayPct }];
  }
  return { basis, slices: kept.map((r) => ({ ...r, share: (r.amount / total) * 100 })) };
}

/** Local calendar date "YYYY-MM-DD" (the date input works in local time, not UTC). */
export function localToday(now = new Date()) {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}

/** Treats share counts within a billionth as equal (the API stores floats). */
export const sameShares = (a: number, b: number) => Math.abs(a - b) < 1e-9;
