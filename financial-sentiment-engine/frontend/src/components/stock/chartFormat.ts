// Number, time and axis helpers for the price chart. Bar dates are exchange wall-clock strings (see lib/market.ts).
import { parseBarDate, type BarTime, type Period } from "@/lib/market";

const MINUS = "−";
const withMinus = (s: string) => s.replace(/^-/, MINUS).replace(/(\s|\()-/g, `$1${MINUS}`);

const currencyCache = new Map<string, Intl.NumberFormat>();
function currencyFormat(currency: string, digits: number, compact = false) {
  const key = `${currency}|${digits}|${compact}`;
  let f = currencyCache.get(key);
  if (!f) {
    try {
      f = new Intl.NumberFormat("en-US", {
        style: "currency", currency, minimumFractionDigits: compact ? 0 : digits, maximumFractionDigits: digits,
        ...(compact ? { notation: "compact" as const } : {}),
      });
    } catch {
      f = new Intl.NumberFormat("en-US", { minimumFractionDigits: compact ? 0 : digits, maximumFractionDigits: digits, ...(compact ? { notation: "compact" as const } : {}) });
    }
    currencyCache.set(key, f);
  }
  return f;
}

/** A price with its currency symbol: $137.77, ₹1,257.00. Prices under 1 keep four decimals. */
export function formatPrice(value: number, currency: string) {
  return withMinus(currencyFormat(currency, Math.abs(value) < 1 ? 4 : 2).format(value));
}

/** An axis label: as few decimals as the tick step needs, compact above 100,000. */
export function formatAxisPrice(value: number, currency: string, step: number) {
  if (Math.abs(value) >= 100_000) return currencyFormat(currency, 1, true).format(value);
  const digits = step >= 1 ? 0 : step >= 0.1 ? 1 : 2;
  return withMinus(currencyFormat(currency, digits).format(value));
}

/** "+14.49 (+11.75%)", "−3.20 (−0.84%)", always with a sign so a loss never relies on colour alone. */
export function formatChange(abs: number, pct: number, currency?: string) {
  const sign = (n: number) => (n > 0 ? "+" : n < 0 ? MINUS : "");
  const a = currency ? currencyFormat(currency, Math.abs(abs) < 1 ? 4 : 2).format(Math.abs(abs)) : Math.abs(abs).toFixed(2);
  return `${sign(abs)}${a} (${sign(pct)}${Math.abs(pct).toFixed(2)}%)`;
}

export function formatPct(pct: number) {
  return `${pct > 0 ? "+" : pct < 0 ? MINUS : ""}${Math.abs(pct).toFixed(2)}%`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const weekday = (t: BarTime) => new Date(Date.UTC(t.y, t.mo - 1, t.d)).getUTCDay();
const clock = (t: BarTime) => `${t.h % 12 === 0 ? 12 : t.h % 12}:${String(t.mi).padStart(2, "0")} ${t.h < 12 ? "AM" : "PM"}`;

/** Tooltip time for a bar: "Thu, Dec 17 · 3:40 PM ET", "Dec 17, 2026", "Week of Dec 15, 2026". */
export function formatBarTime(date: string, period: Period, zoneLabel?: string) {
  const t = parseBarDate(date);
  if (!t) return date;
  const day = `${MONTHS[t.mo - 1]} ${t.d}`;
  if (t.hasTime) return `${DAYS[weekday(t)]}, ${day} · ${clock(t)}${zoneLabel ? ` ${zoneLabel}` : ""}`;
  if (period === "5y") return `Week of ${day}, ${t.y}`;
  return `${DAYS[weekday(t)]}, ${day}, ${t.y}`;
}

/* ------------------------------------------------------------------ axes */

/** Round tick values ("nice numbers") covering [min, max]. */
export function niceTicks(min: number, max: number, count = 4): { ticks: number[]; step: number; lo: number; hi: number } {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return { ticks: [], step: 1, lo: 0, hi: 1 };
  if (min === max) { const d = Math.abs(min) * 0.01 || 1; min -= d; max += d; }
  const raw = (max - min) / Math.max(1, count);
  const mag = 10 ** Math.floor(Math.log10(raw));
  const norm = raw / mag;
  const step = (norm < 1.5 ? 1 : norm < 2.25 ? 2 : norm < 3.5 ? 2.5 : norm < 7.5 ? 5 : 10) * mag;
  const lo = Math.ceil(min / step) * step;
  const ticks: number[] = [];
  for (let v = lo; v <= max + step * 1e-9; v += step) ticks.push(+v.toFixed(10));
  return { ticks, step, lo: min, hi: max };
}

export type XTick = { index: number; label: string };

/** Time ticks for a period: hours for 1D, days for 5D/1M, months for 1Y, years for 5Y; thinned to fit `max`. */
export function timeTicks(dates: string[], period: Period, max: number): XTick[] {
  const parsed = dates.map(parseBarDate);
  const cands: XTick[] = [];
  parsed.forEach((t, i) => {
    if (!t) return;
    const prev = i > 0 ? parsed[i - 1] : null;
    switch (period) {
      case "1d":
        if (t.mi === 0 && i > 0) cands.push({ index: i, label: `${t.h % 12 === 0 ? 12 : t.h % 12} ${t.h < 12 ? "AM" : "PM"}` });
        break;
      case "5d":
        if (!prev || prev.d !== t.d) cands.push({ index: i, label: `${DAYS[weekday(t)]} ${t.d}` });
        break;
      case "1mo":
        cands.push({ index: i, label: `${MONTHS[t.mo - 1]} ${t.d}` });
        break;
      case "1y":
        if (prev ? prev.mo !== t.mo : t.d <= 3) cands.push({ index: i, label: t.mo === 1 ? String(t.y) : MONTHS[t.mo - 1] });
        break;
      case "5y":
        if (prev ? prev.y !== t.y : t.mo === 1 && t.d <= 7) cands.push({ index: i, label: String(t.y) });
        break;
    }
  });
  if (!cands.length && dates.length > 1) {
    // e.g. a 1D chart shorter than an hour: start and end.
    const a = parsed[0], b = parsed[parsed.length - 1];
    if (a && b) return [{ index: 0, label: clock(a) }, { index: dates.length - 1, label: clock(b) }];
  }
  if (cands.length <= max) return cands;
  const k = Math.ceil(cands.length / max);
  // Keep the newest tick and step back from it, so the right edge (now) is always labelled.
  const kept: XTick[] = [];
  for (let i = cands.length - 1; i >= 0; i -= k) kept.unshift(cands[i]);
  return kept;
}
