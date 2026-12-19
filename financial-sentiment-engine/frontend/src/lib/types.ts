// Shapes returned by the FastAPI backend (backend/app/main.py). Optional fields may be missing on older rows.

export type SentimentLabel = "bullish" | "bearish" | "neutral";

/** GET /api/sentiments: the latest graded headline per ticker (worker output). */
export interface SentimentRow {
  asset_symbol: string;
  sentiment_score: number; // model confidence, 1–100
  sentiment_label: string; // usually bullish | bearish | neutral
  news_source: string; // the headline text
  created_at: string; // when it was graded (ISO)
  provider?: string | null; // publisher, when the backend stores it
  published_at?: string | null; // when the article was published
  url?: string | null;
  model_status?: string | null; // "ok" or "fallback" (grading model unavailable)
  news_status?: string | null; // "ok" or "none" (no news found)
}

export interface Suggestion {
  symbol: string;
  name: string;
  exchange: string;
}

export interface WatchItem {
  id: number;
  ticker: string;
  name: string;
  price: number | null;
  change_percent: number | null;
  currency: string;
}

export interface PortfolioItem {
  id: number;
  ticker: string;
  name: string;
  shares: number;
  purchase_date: string; // YYYY-MM-DD
  purchase_price: number;
  current_price: number | null;
  previous_close: number | null;
  currency: string;
}

export interface ChartPoint {
  Date: string; // "YYYY-MM-DD HH:MM" for 1d/5d, "YYYY-MM-DD" otherwise (exchange local time)
  Close: number;
}

export type ChartPeriod = "1d" | "5d" | "1mo" | "1y" | "5y";

/** GET /api/search/{ticker} */
export interface TickerSnapshot {
  symbol: string;
  name: string;
  currency: string;
  current_price: number;
  sentiments: HeadlineGrade[];
  chart_data: ChartPoint[];
}

/** One headline graded by the model (GET /api/search/{ticker}/sentiments). */
export interface HeadlineGrade {
  headline: string;
  sentiment_label: string;
  sentiment_score: number;
  url?: string;
  provider?: string | null;
  published_at?: string | null;
}

export interface TickerSentiments {
  sentiments: HeadlineGrade[];
  model_status?: string | null;
  news_status?: string | null;
}

export interface LoginResponse {
  access_token: string;
  token_type: string;
  username: string;
}

export interface Health {
  status: string;
  db: string;
  redis: string;
  ollama?: string;
}

export interface RagCitation {
  text: string;
  source: string;
  score: number;
}

export interface RagAnswer {
  answer: string;
  citations: RagCitation[];
}
