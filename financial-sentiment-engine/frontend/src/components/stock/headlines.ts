// Graded headlines for one stock (GET /api/search/{ticker}/sentiments), normalised so the page never has to guess.
// Current shape: { sentiments: [{ headline, sentiment_label, sentiment_score, url, provider, published_at, graded, no_news }],
//                  model_available, no_news }. Older backends sent only { sentiments: [{ headline, sentiment_label,
// sentiment_score, url }] }: missing flags count as unknown, and an unknown grade is shown as it was before.
import { sentimentOf } from "@/lib/format";
import type { SentimentLabel } from "@/lib/types";

export type RawHeadline = {
  headline?: string | null;
  sentiment_label?: string | null;
  sentiment_score?: number | null;
  url?: string | null;
  provider?: string | null;
  published_at?: string | null;
  graded?: boolean | null;
  no_news?: boolean | null;
};
export type RawSentiments = { sentiments?: RawHeadline[] | null; model_available?: boolean | null; no_news?: boolean | null };

export type Headline = {
  key: string;
  headline: string;
  url: string | null;
  provider: string | null;
  publishedAt: string | null;
  /** null when the model didn't grade it (offline or unreadable answer): the neutral/50 the API sends is a placeholder. */
  grade: { label: SentimentLabel; score: number } | null;
};

export type HeadlineSet = {
  items: Headline[];
  /** false: Llama 3 couldn't be reached. null: the API didn't say. */
  modelAvailable: boolean | null;
  noNews: boolean;
};

const safeUrl = (u: string | null | undefined) => (u && /^https?:\/\//i.test(u) ? u : null);

export function normaliseHeadlines(raw: RawSentiments | null | undefined): HeadlineSet {
  const rows = Array.isArray(raw?.sentiments) ? raw.sentiments : [];
  const modelAvailable = typeof raw?.model_available === "boolean" ? raw.model_available : null;
  const noNews = raw?.no_news === true || rows.length === 0 || rows.every((r) => r.no_news === true);
  if (noNews) return { items: [], modelAvailable, noNews: true };

  const items = rows
    .filter((r) => r.no_news !== true && typeof r.headline === "string" && r.headline.trim())
    .map((r, i): Headline => {
      const score = typeof r.sentiment_score === "number" && Number.isFinite(r.sentiment_score) ? r.sentiment_score : null;
      const graded = r.graded !== false && modelAvailable !== false && score != null && !!r.sentiment_label;
      return {
        key: `${i}-${r.url ?? r.headline}`,
        headline: r.headline!.trim(),
        url: safeUrl(r.url),
        provider: r.provider?.trim() || null,
        publishedAt: r.published_at || null,
        grade: graded ? { label: sentimentOf(r.sentiment_label), score: score! } : null,
      };
    });
  return { items, modelAvailable, noNews: items.length === 0 };
}

export const SENTIMENT_ORDER: SentimentLabel[] = ["bullish", "neutral", "bearish"];

export type HeadlineSummary = {
  graded: number;
  total: number;
  counts: Record<SentimentLabel, number>;
  /** Mean model confidence over graded headlines, 1–100. */
  avgScore: number | null;
  /** The most common label, or null when two labels tie for first. */
  lead: SentimentLabel | null;
};

export function summarise(items: Headline[]): HeadlineSummary {
  const counts: Record<SentimentLabel, number> = { bullish: 0, neutral: 0, bearish: 0 };
  let sum = 0, graded = 0;
  for (const h of items) {
    if (!h.grade) continue;
    counts[h.grade.label]++;
    sum += h.grade.score;
    graded++;
  }
  const max = Math.max(...SENTIMENT_ORDER.map((l) => counts[l]));
  const leaders = SENTIMENT_ORDER.filter((l) => counts[l] === max);
  return { graded, total: items.length, counts, avgScore: graded ? sum / graded : null, lead: graded && leaders.length === 1 ? leaders[0] : null };
}
