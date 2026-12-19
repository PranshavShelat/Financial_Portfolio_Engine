// Number, money, percent and time formatting. Changes are always signed, with a real minus sign (U+2212).
import type { SentimentLabel } from "./types";

const MINUS = "−";
const fixMinus = (s: string) => s.replace(/-/g, MINUS);

const moneyCache = new Map<string, Intl.NumberFormat>();
function moneyFormat(currency: string, digits: number, compact: boolean, signed: boolean) {
  const key = `${currency}|${digits}|${compact}|${signed}`;
  let f = moneyCache.get(key);
  if (!f) {
    try {
      f = new Intl.NumberFormat("en-US", {
        style: "currency", currency: currency || "USD", currencyDisplay: "narrowSymbol",
        minimumFractionDigits: compact ? 0 : digits, maximumFractionDigits: digits,
        notation: compact ? "compact" : "standard", signDisplay: signed ? "exceptZero" : "auto",
      });
    } catch {
      f = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: digits });
    }
    moneyCache.set(key, f);
  }
  return f;
}

/** 1234.5 → "$1,234.50"; INR → "₹1,234.50". `signed` adds + or −. */
export function formatMoney(value: number | null | undefined, currency = "USD", opts: { signed?: boolean; compact?: boolean; digits?: number } = {}) {
  if (value == null || !Number.isFinite(value)) return "—";
  const digits = opts.digits ?? (Math.abs(value) < 1 && value !== 0 ? 4 : 2);
  return fixMinus(moneyFormat(currency, digits, !!opts.compact, !!opts.signed).format(value));
}

/** 1.234 → "+1.23%", −0.5 → "−0.50%". Pass a percentage (not a fraction). */
export function formatPercent(value: number | null | undefined, opts: { signed?: boolean; digits?: number } = {}) {
  if (value == null || !Number.isFinite(value)) return "—";
  const f = new Intl.NumberFormat("en-US", {
    minimumFractionDigits: opts.digits ?? 2, maximumFractionDigits: opts.digits ?? 2,
    signDisplay: opts.signed === false ? "auto" : "exceptZero",
  });
  return fixMinus(f.format(value)) + "%";
}

/** Share counts and other plain numbers: up to 4 decimals, no trailing zeros. */
export function formatNumber(value: number | null | undefined, maxDigits = 4) {
  if (value == null || !Number.isFinite(value)) return "—";
  return fixMinus(new Intl.NumberFormat("en-US", { maximumFractionDigits: maxDigits }).format(value));
}

export function formatCompact(value: number | null | undefined) {
  if (value == null || !Number.isFinite(value)) return "—";
  return fixMinus(new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(value));
}

export type Direction = "up" | "down" | "flat";
export const direction = (v: number | null | undefined): Direction => (v == null || !Number.isFinite(v) || v === 0 ? "flat" : v > 0 ? "up" : "down");

/** Parses API timestamps. Strings without a zone are taken as UTC (Postgres/FastAPI style). */
export function parseDate(value: string | number | Date | null | undefined): Date | null {
  if (value == null) return null;
  if (value instanceof Date) return value;
  if (typeof value === "number") return new Date(value);
  const s = /[zZ]|[+-]\d\d:?\d\d$/.test(value) ? value : value.replace(" ", "T") + "Z";
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** "just now", "3 min ago", "2 h ago", "yesterday", "Dec 17". */
export function relativeTime(value: string | number | Date | null | undefined, now = Date.now()) {
  const d = parseDate(value);
  if (!d) return "—";
  const s = Math.round((now - d.getTime()) / 1000);
  if (s < 45) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  if (h < 48) return "yesterday";
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

/** Full local date and time for titles and tooltips: "Dec 17, 2026, 4:05 PM". */
export function formatDateTime(value: string | number | Date | null | undefined) {
  const d = parseDate(value);
  return d ? d.toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }) : "—";
}

export function formatDate(value: string | Date | null | undefined) {
  if (!value) return "—";
  const d = typeof value === "string" && /^\d{4}-\d\d-\d\d$/.test(value) ? new Date(value + "T00:00:00") : parseDate(value);
  return d ? d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "—";
}

/** Normalises the model's label; anything unexpected counts as neutral. */
export function sentimentOf(label: string | null | undefined): SentimentLabel {
  const l = (label ?? "").toLowerCase().trim();
  return l === "bullish" || l === "bearish" ? l : "neutral";
}

export const sentimentWord: Record<SentimentLabel, string> = { bullish: "Bullish", bearish: "Bearish", neutral: "Neutral" };
