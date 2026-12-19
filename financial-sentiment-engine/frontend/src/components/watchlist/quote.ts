// Day change and market state for one watchlist row, from data the API already returns.
//   GET /api/watchlist            → price (latest quote) and change_percent (against Yahoo's previousClose)
//   GET /api/chart/{t}?period=1mo → daily closes: the previous session's close
//   GET /api/chart/{t}?period=1d  → the latest session's 5-minute bars: when the price is from, open or closed
// The change is the latest price against the previous session's close (lib/market previousClose + change). When the
// bars are missing it falls back to the API's own percentage, from which the $ change follows.
import { change, marketState, previousClose, sessionDate, type Bar, type Change, type MarketState } from "@/lib/market";
import type { SentimentRow, WatchItem } from "@/lib/types";

export type RowBars = { daily: Bar[]; intraday: Bar[] };

export type RowQuote = {
  price: number | null;
  previousClose: number | null;
  dayChange: Change | null;
  /** null until the bars are in (or when they failed). */
  market: MarketState | null;
};

const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const last = <T,>(xs: T[]) => (xs.length ? xs[xs.length - 1] : undefined);

export function rowQuote(item: Pick<WatchItem, "ticker" | "price" | "change_percent">, bars: RowBars | null, now: Date = new Date()): RowQuote {
  const daily = bars?.daily ?? [];
  const intraday = bars?.intraday ?? [];
  const apiPrice = finite(item.price) && item.price > 0 ? item.price : null;
  const price = apiPrice ?? last(intraday)?.Close ?? last(daily)?.Close ?? null;

  const latest = last(intraday)?.Date ?? last(daily)?.Date;
  let prev = latest ? previousClose(sessionDate(latest), daily, intraday) : null;
  if (prev == null && apiPrice != null && finite(item.change_percent) && item.change_percent > -100) {
    prev = apiPrice / (1 + item.change_percent / 100);
  }
  const market = latest ? marketState(item.ticker, latest, now, intraday.length ? 5 : 1440) : null;
  return { price, previousClose: prev, dayChange: change(prev, price), market };
}

/* ------------------------------------------------------------------ sentiment */

/** GET /api/sentiments row with the newer optional fields (missing on older backends). */
export type SentimentRowV2 = SentimentRow & {
  news_provider?: string | null;
  news_url?: string | null;
  news_published_at?: string | null;
  /** true: graded by the model; false: model unavailable, the neutral/50 is a placeholder; null/missing: unknown. */
  graded_ok?: boolean | null;
  no_news?: boolean | null;
};

export type SentimentView =
  | { kind: "graded"; row: SentimentRowV2 }
  | { kind: "offline"; row: SentimentRowV2 }
  | { kind: "no-news"; row: SentimentRowV2 }
  | { kind: "pending" }
  | { kind: "unavailable" };

export function sentimentView(row: SentimentRowV2 | undefined, loadFailed: boolean): SentimentView {
  if (!row) return loadFailed ? { kind: "unavailable" } : { kind: "pending" };
  if (row.no_news) return { kind: "no-news", row };
  if (row.graded_ok === false) return { kind: "offline", row };
  return { kind: "graded", row };
}

/** Sort key from most bullish to most bearish: +confidence, 0 for neutral, −confidence. Not graded sorts last. */
export function sentimentSortKey(v: SentimentView): number | null {
  if (v.kind !== "graded") return null;
  const score = finite(v.row.sentiment_score) ? v.row.sentiment_score : 0;
  const l = (v.row.sentiment_label ?? "").toLowerCase();
  return l === "bullish" ? score : l === "bearish" ? -score : 0;
}
