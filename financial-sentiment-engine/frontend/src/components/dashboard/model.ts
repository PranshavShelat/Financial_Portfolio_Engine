// Turns GET /api/sentiments rows (new and old shapes) into one honest row type, plus the counts the page shows.
import { parseDate, sentimentOf } from "@/lib/format";
import type { SentimentLabel, SentimentRow } from "@/lib/types";

/** Fields added to /api/sentiments by the backend; missing on older APIs, null on rows saved before they existed. */
type RawRow = SentimentRow & {
  news_provider?: string | null;
  news_url?: string | null;
  news_published_at?: string | null;
  graded_ok?: boolean | null;
  no_news?: boolean | null;
};

/**
 * graded: a headline with a grade from the model (or an old row that predates graded_ok)
 * offline: a headline the model could not grade; its neutral/50 is a placeholder and is never shown
 * no-news: the worker found no headline for the asset
 */
export type RowStatus = "graded" | "offline" | "no-news";

export interface PulseRow {
  symbol: string;
  name: string | null;
  headline: string;
  label: SentimentLabel;
  score: number | null;
  status: RowStatus;
  provider: string | null;
  url: string | null;
  publishedAt: string | null;
  gradedAt: string;
}

/** The worker's always-tracked assets, with the names the old dashboard gave them. */
export const CORE_NAMES: Record<string, string> = {
  "^NSEI": "Nifty 50",
  "NQ=F": "Nasdaq 100",
  "BANKBEES.NS": "Bankbees ETF",
  GLD: "Gold",
};

const NO_NEWS_TEXT = "No recent news found for this asset.";

/** Only http(s) links are rendered, so a bad stored URL can never become a javascript: link. */
function safeUrl(u: string | null | undefined) {
  if (!u) return null;
  try {
    const url = new URL(u);
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

function toRow(r: RawRow): PulseRow {
  const headline = (r.news_source ?? "").trim();
  const noNews = r.no_news === true || r.news_status === "none" || headline === NO_NEWS_TEXT || !headline;
  const offline = !noNews && (r.graded_ok === false || r.model_status === "fallback");
  const score = Number(r.sentiment_score);
  return {
    symbol: r.asset_symbol,
    name: CORE_NAMES[r.asset_symbol] ?? null,
    headline,
    label: sentimentOf(r.sentiment_label),
    score: Number.isFinite(score) ? score : null,
    status: noNews ? "no-news" : offline ? "offline" : "graded",
    provider: r.news_provider ?? r.provider ?? null,
    url: safeUrl(r.news_url ?? r.url),
    publishedAt: r.news_published_at ?? r.published_at ?? null,
    gradedAt: r.created_at,
  };
}

const time = (v: string | null) => parseDate(v)?.getTime() ?? 0;

/** Headlines first, newest publish time first (graded time when unknown); "no news" rows last. */
export function normalise(data: unknown): PulseRow[] {
  if (!Array.isArray(data)) throw new Error("The server sent an unexpected answer.");
  return (data as RawRow[])
    .filter((r) => r && typeof r.asset_symbol === "string")
    .map(toRow)
    .sort((a, b) =>
      Number(a.status === "no-news") - Number(b.status === "no-news")
      || time(b.publishedAt ?? b.gradedAt) - time(a.publishedAt ?? a.gradedAt)
      || a.symbol.localeCompare(b.symbol));
}

export interface PulseSummary {
  total: number;
  graded: number;
  offline: number;
  noNews: number;
  split: Record<SentimentLabel, number>;
  /** Tickers behind each count. */
  splitSymbols: Record<SentimentLabel, string[]>;
  /** The graded row with the highest confidence (newest wins a tie), and the others at the same score. */
  top: { row: PulseRow; tied: PulseRow[] } | null;
  lastGradedAt: string | null;
}

export function summarise(rows: PulseRow[]): PulseSummary {
  const split: Record<SentimentLabel, number> = { bullish: 0, neutral: 0, bearish: 0 };
  const splitSymbols: Record<SentimentLabel, string[]> = { bullish: [], neutral: [], bearish: [] };
  let offline = 0, noNews = 0, last: string | null = null;
  const graded: PulseRow[] = [];
  for (const r of rows) {
    if (r.status === "graded") { graded.push(r); split[r.label]++; splitSymbols[r.label].push(r.symbol); }
    else if (r.status === "offline") offline++;
    else noNews++;
    if (time(r.gradedAt) > time(last)) last = r.gradedAt;
  }
  const scored = graded.filter((r) => r.score != null)
    .sort((a, b) => (b.score! - a.score!) || time(b.gradedAt) - time(a.gradedAt));
  const top = scored[0] ? { row: scored[0], tied: scored.slice(1).filter((r) => r.score === scored[0].score) } : null;
  return { total: rows.length, graded: graded.length, offline, noNews, split, splitSymbols, top, lastGradedAt: last };
}

export type SentimentFilter = "all" | SentimentLabel | "offline" | "no-news";

export function matches(r: PulseRow, sentiment: SentimentFilter, query: string) {
  if (sentiment === "offline" || sentiment === "no-news") { if (r.status !== sentiment) return false; }
  else if (sentiment !== "all" && (r.status !== "graded" || r.label !== sentiment)) return false;
  const q = query.trim().toLowerCase();
  return !q || r.symbol.toLowerCase().includes(q) || (r.name?.toLowerCase().includes(q) ?? false);
}
