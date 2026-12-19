// Market maths for the stock page, derived only from the existing endpoints:
//   GET /api/search/{t}            → { symbol, name, currency, current_price, chart_data: Bar[] } (today's 5-minute bars)
//   GET /api/chart/{t}?period=...  → Bar[]  (1d: 5 min, 5d: 15 min, 1mo/1y: daily, 5y: weekly)
// Bar dates are the exchange's local wall-clock time ("YYYY-MM-DD HH:MM" intraday, "YYYY-MM-DD" daily), so they are
// compared with "now" converted to the same time zone, never parsed as the browser's local time.

export type Bar = { Date: string; Close: number };
export type Period = "1d" | "5d" | "1mo" | "1y" | "5y";
export const PERIODS: { value: Period; label: string; long: string }[] = [
  { value: "1d", label: "1D", long: "1 day" },
  { value: "5d", label: "5D", long: "5 days" },
  { value: "1mo", label: "1M", long: "1 month" },
  { value: "1y", label: "1Y", long: "1 year" },
  { value: "5y", label: "5Y", long: "5 years" },
];
/** Minutes per bar for each period, as the API requests them. */
export const BAR_MINUTES: Record<Period, number> = { "1d": 5, "5d": 15, "1mo": 1440, "1y": 1440, "5y": 10080 };

/* ------------------------------------------------------------------ dates */

export type BarTime = { y: number; mo: number; d: number; h: number; mi: number; hasTime: boolean };

export function parseBarDate(s: string): BarTime | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?/.exec(s);
  if (!m) return null;
  return { y: +m[1], mo: +m[2], d: +m[3], h: m[4] ? +m[4] : 0, mi: m[5] ? +m[5] : 0, hasTime: !!m[4] };
}
/** The session date ("YYYY-MM-DD") of a bar. */
export const sessionDate = (s: string) => s.slice(0, 10);
/** Minutes since 1970 for a wall-clock time, ignoring time zones (both sides must be in the same zone). */
const wallMinutes = (t: BarTime) => Date.UTC(t.y, t.mo - 1, t.d, t.h, t.mi) / 60000;

/* ------------------------------------------------------------------ exchanges */

export type Exchange = {
  timeZone: string;
  zoneLabel: string;
  /** Regular session in local minutes after midnight; null for instruments that trade around the clock. */
  session: { open: number; close: number } | null;
};

const NEW_YORK: Exchange = { timeZone: "America/New_York", zoneLabel: "ET", session: { open: 9 * 60 + 30, close: 16 * 60 } };
const INDIA: Exchange = { timeZone: "Asia/Kolkata", zoneLabel: "IST", session: { open: 9 * 60 + 15, close: 15 * 60 + 30 } };
const INDIA_INDICES = new Set(["^NSEI", "^BSESN", "^NSEBANK", "^CNXIT", "^INDIAVIX"]);

/** Best guess at where a Yahoo symbol trades. Unknown suffixes are treated as US equities. */
export function exchangeFor(symbol: string): Exchange {
  const s = symbol.toUpperCase();
  if (s.endsWith(".NS") || s.endsWith(".BO") || INDIA_INDICES.has(s)) return INDIA;
  // Futures (NQ=F), currencies (EURUSD=X) and crypto (BTC-USD) trade nearly around the clock: no open/closed claim.
  if (s.endsWith("=F") || s.endsWith("=X") || /-(USD|EUR|INR|USDT)$/.test(s)) return { ...NEW_YORK, session: null };
  return NEW_YORK;
}

/** The current wall-clock time in a time zone. */
export function nowIn(timeZone: string, now: Date = new Date()): BarTime & { weekday: number } {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", weekday: "short", hourCycle: "h23",
    }).formatToParts(now).map((p) => [p.type, p.value]),
  );
  const weekday = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(parts.weekday);
  return { y: +parts.year, mo: +parts.month, d: +parts.day, h: +parts.hour % 24, mi: +parts.minute, hasTime: true, weekday };
}

/* ------------------------------------------------------------------ market state */

export type MarketState = {
  /** open: the latest bar is fresh and the session is running. closed: outside the session or the data is stale.
   *  asOf: around-the-clock instruments, or anything we can't judge: just say when the price is from. */
  status: "open" | "closed" | "asOf";
  /** When the latest price is from, e.g. "Dec 17, 4:00 PM ET". */
  asOfLabel: string;
  /** Short sentence for the page, e.g. "Market closed · as of Dec 17, 4:00 PM ET". */
  label: string;
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function formatWallTime(t: BarTime, opts: { date?: boolean; time?: boolean } = {}): string {
  const { date = true, time = t.hasTime } = opts;
  const out: string[] = [];
  if (date) out.push(`${MONTHS[t.mo - 1]} ${t.d}`);
  if (time) {
    const h12 = t.h % 12 === 0 ? 12 : t.h % 12;
    out.push(`${h12}:${String(t.mi).padStart(2, "0")} ${t.h < 12 ? "AM" : "PM"}`);
  }
  return out.join(", ");
}

/**
 * Open or closed, from the latest bar's time and the clock. A bar's time is when it starts, so its price is as of
 * `barMinutes` later (capped at the session close): the 15:55 bar is the 4:00 PM close.
 */
export function marketState(symbol: string, latestBar: string | undefined, now: Date = new Date(), barMinutes = 5): MarketState {
  const ex = exchangeFor(symbol);
  const bar = latestBar ? parseBarDate(latestBar) : null;
  if (!bar) return { status: "asOf", asOfLabel: "", label: "No recent prices" };

  let asOf = bar;
  if (bar.hasTime) {
    let end = bar.h * 60 + bar.mi + barMinutes;
    if (ex.session && bar.h * 60 + bar.mi < ex.session.close) end = Math.min(end, ex.session.close);
    asOf = { ...bar, h: Math.floor(end / 60) % 24, mi: end % 60 };
  }
  const asOfLabel = `${formatWallTime(asOf)}${asOf.hasTime ? ` ${ex.zoneLabel}` : ""}`;

  if (!ex.session || !bar.hasTime) return { status: "asOf", asOfLabel, label: `As of ${asOfLabel}` };

  const local = nowIn(ex.timeZone, now);
  const minuteOfDay = local.h * 60 + local.mi;
  const inSession = local.weekday >= 1 && local.weekday <= 5 && minuteOfDay >= ex.session.open && minuteOfDay < ex.session.close;
  const age = wallMinutes(local) - wallMinutes(bar);
  if (inSession && age >= -5 && age <= 20 + barMinutes) return { status: "open", asOfLabel, label: `Market open · as of ${asOfLabel}` };
  return { status: "closed", asOfLabel, label: `Market closed · as of ${asOfLabel}` };
}

/* ------------------------------------------------------------------ previous close and change */

/**
 * The last close of the session before `latestSession`.
 * Primary source: daily closes (period=1mo). Fallback: the last intraday bar of an earlier session (period=5d).
 */
export function previousClose(latestSession: string, daily: Bar[] = [], intraday: Bar[] = []): number | null {
  for (let i = daily.length - 1; i >= 0; i--) {
    if (sessionDate(daily[i].Date) < latestSession && Number.isFinite(daily[i].Close)) return daily[i].Close;
  }
  for (let i = intraday.length - 1; i >= 0; i--) {
    if (sessionDate(intraday[i].Date) < latestSession && Number.isFinite(intraday[i].Close)) return intraday[i].Close;
  }
  return null;
}

export type Change = { abs: number; pct: number; direction: "up" | "down" | "flat" };

export function change(from: number | null | undefined, to: number | null | undefined): Change | null {
  if (from == null || to == null || !Number.isFinite(from) || !Number.isFinite(to) || from === 0) return null;
  const abs = to - from;
  const pct = (abs / from) * 100;
  // Treat moves that round to 0.00% as flat so they aren't coloured as a gain or loss.
  const direction = Math.abs(pct) < 0.005 ? "flat" : abs > 0 ? "up" : "down";
  return { abs, pct, direction };
}

/** First-to-last change of a series (used for every period except 1D, which compares with the previous close). */
export function periodChange(bars: Bar[], previous?: number | null): Change | null {
  if (!bars.length) return null;
  return change(previous ?? bars[0].Close, bars[bars.length - 1].Close);
}

/* ------------------------------------------------------------------ loader */

export type StockOverview = {
  symbol: string;
  name: string;
  currency: string;
  /** Latest price: the quote's current price, or the last intraday close when the quote has none. */
  price: number | null;
  previousClose: number | null;
  dayChange: Change | null;
  /** Today's (latest session's) 5-minute bars. */
  intraday: Bar[];
  /** Daily closes for the last month (period=1mo), empty when they failed to load. */
  daily: Bar[];
  latestSession: string | null;
  market: MarketState;
};

export class StockNotFoundError extends Error {
  constructor(symbol: string) { super(`No prices found for ${symbol}`); this.name = "StockNotFoundError"; }
}

const API = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000").replace(/\/$/, "");

/** A non-2xx answer; `status` is the HTTP status. */
export class HttpError extends Error {
  constructor(public status: number, statusText: string) { super(`${status} ${statusText}`.trim()); this.name = "HttpError"; }
}

async function getJSON<T>(url: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, { signal });
  if (!res.ok) throw new HttpError(res.status, res.statusText);
  return res.json() as Promise<T>;
}

export const chartUrl = (symbol: string, period: Period, base = API) => `${base}/api/chart/${encodeURIComponent(symbol)}?period=${period}`;

/** Fetch the quote, today's bars and the daily closes in parallel and derive price, previous close and market state. */
export async function loadStockOverview(symbol: string, opts: { base?: string; signal?: AbortSignal; now?: Date } = {}): Promise<StockOverview> {
  const base = opts.base ?? API;
  type Search = { symbol: string; name: string; currency: string; current_price: number | null; chart_data: Bar[] };
  const [quote, daily] = await Promise.all([
    // The API answers 404 when Yahoo Finance raises for the symbol.
    getJSON<Search>(`${base}/api/search/${encodeURIComponent(symbol)}`, opts.signal).catch((e: unknown) => {
      throw e instanceof HttpError && e.status === 404 ? new StockNotFoundError(symbol.toUpperCase()) : e;
    }),
    getJSON<Bar[]>(chartUrl(symbol, "1mo", base), opts.signal).catch(() => [] as Bar[]),
  ]);
  const intraday = (quote.chart_data ?? []).filter((b) => Number.isFinite(b.Close));
  const quotePrice = quote.current_price && Number.isFinite(quote.current_price) && quote.current_price > 0 ? quote.current_price : null;
  // The API answers 200 with price 0 and no bars for symbols it can't find.
  if (!intraday.length && !quotePrice && !daily.length) throw new StockNotFoundError(symbol.toUpperCase());

  const latestSession = intraday.length ? sessionDate(intraday[intraday.length - 1].Date) : daily.length ? sessionDate(daily[daily.length - 1].Date) : null;
  let prev = latestSession ? previousClose(latestSession, daily) : null;
  if (prev == null && latestSession) {
    const fiveDay = await getJSON<Bar[]>(chartUrl(symbol, "5d", base), opts.signal).catch(() => [] as Bar[]);
    prev = previousClose(latestSession, [], fiveDay);
  }
  const price = quotePrice ?? (intraday.length ? intraday[intraday.length - 1].Close : null);
  const latestBar = intraday.length ? intraday[intraday.length - 1].Date : daily.length ? daily[daily.length - 1].Date : undefined;
  return {
    symbol: quote.symbol || symbol.toUpperCase(),
    name: quote.name || symbol.toUpperCase(),
    currency: quote.currency || "USD",
    price,
    previousClose: prev,
    dayChange: change(prev, price),
    intraday,
    daily,
    latestSession,
    market: marketState(symbol, latestBar, opts.now, intraday.length ? 5 : 1440),
  };
}

/** Bars for a chart period. Today's bars come with the quote, so 1D can reuse them instead of fetching again. */
export async function loadBars(symbol: string, period: Period, opts: { base?: string; signal?: AbortSignal } = {}): Promise<Bar[]> {
  const bars = await getJSON<Bar[]>(chartUrl(symbol, period, opts.base ?? API), opts.signal);
  return bars.filter((b) => Number.isFinite(b.Close));
}
