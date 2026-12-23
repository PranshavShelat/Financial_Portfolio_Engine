"use client";

// Price chart for the stock page: one line coloured by the period's change, a dashed previous-close line on 1D,
// a crosshair with a readout (mouse, touch drag, or arrow keys) and its own loading, error and empty states.
// Colours come from the design tokens (CSS variables), read at runtime so both themes work.

import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { Area, AreaChart, CartesianGrid, ReferenceDot, ReferenceLine, XAxis, YAxis, type XAxisTickContentProps } from "recharts";
import { PERIODS, exchangeFor, periodChange, change as changeBetween, type Bar, type Change, type Period } from "@/lib/market";
import { formatAxisPrice, formatBarTime, formatChange, formatPct, formatPrice, niceTicks, timeTicks } from "./chartFormat";

/* ------------------------------------------------------------------ theme colours */

const TOKENS = ["--text", "--muted", "--subtle", "--border", "--surface", "--surface-2", "--gain", "--loss", "--accent", "--focus"] as const;
type Token = (typeof TOKENS)[number];
// Used only until the design tokens exist (or if a token is missing).
const FALLBACK: Record<"dark" | "light", Record<Token, string>> = {
  dark: { "--text": "#e7eaee", "--muted": "#a1a9b4", "--subtle": "#6c7480", "--border": "#262b33", "--surface": "#12151a", "--surface-2": "#1a1e24", "--gain": "#3ccf8e", "--loss": "#ff6b6b", "--accent": "#4c9dff", "--focus": "#4c9dff" },
  light: { "--text": "#12161c", "--muted": "#525c68", "--subtle": "#8a929c", "--border": "#e3e6ea", "--surface": "#ffffff", "--surface-2": "#f4f5f7", "--gain": "#0f7b4b", "--loss": "#c62f2f", "--accent": "#1557d6", "--focus": "#1557d6" },
};

function readColors(): Record<Token, string> {
  const root = document.documentElement;
  const css = getComputedStyle(root);
  const explicit = root.dataset.theme;
  const dark = explicit ? explicit === "dark" : root.classList.contains("dark") || matchMedia("(prefers-color-scheme: dark)").matches;
  const fb = FALLBACK[dark ? "dark" : "light"];
  return Object.fromEntries(TOKENS.map((t) => [t, css.getPropertyValue(t).trim() || fb[t]])) as Record<Token, string>;
}

/** Resolved token colours, refreshed when the theme changes (attribute/class on <html> or the OS preference). */
function useThemeColors() {
  const [colors, setColors] = useState<Record<Token, string>>(FALLBACK.dark);
  useLayoutEffect(() => {
    const update = () => setColors(readColors());
    update();
    const mo = new MutationObserver(update);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "data-theme", "style"] });
    const mq = matchMedia("(prefers-color-scheme: dark)");
    mq.addEventListener("change", update);
    return () => { mo.disconnect(); mq.removeEventListener("change", update); };
  }, []);
  return colors;
}

function usePrefersReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const mq = matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);
  return reduced;
}

/* ------------------------------------------------------------------ period switcher */

export type PeriodSwitcherProps = { value: Period; onChange: (p: Period) => void; disabled?: boolean; className?: string; label?: string };

/** 1D 5D 1M 1Y 5Y as a radio group: one tab stop, arrow keys move and select. */
export function PeriodSwitcher({ value, onChange, disabled, className = "", label = "Chart period" }: PeriodSwitcherProps) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const move = (e: KeyboardEvent<HTMLDivElement>) => {
    const i = PERIODS.findIndex((p) => p.value === value);
    const next = e.key === "ArrowRight" || e.key === "ArrowDown" ? i + 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? i - 1 : e.key === "Home" ? 0 : e.key === "End" ? PERIODS.length - 1 : null;
    if (next == null) return;
    e.preventDefault();
    const j = (next + PERIODS.length) % PERIODS.length;
    onChange(PERIODS[j].value);
    refs.current[j]?.focus();
  };
  return (
    <div role="radiogroup" aria-label={label} onKeyDown={move}
      className={`inline-flex rounded-lg border border-[var(--border)] bg-[var(--surface-2)] p-0.5 ${className}`}>
      {PERIODS.map((p, i) => {
        const on = p.value === value;
        return (
          <button key={p.value} ref={(el) => { refs.current[i] = el; }} type="button" role="radio" aria-checked={on} aria-label={p.long}
            tabIndex={on ? 0 : -1} disabled={disabled} onClick={() => onChange(p.value)}
            className={`min-w-10 rounded-md px-2.5 py-1.5 text-xs font-semibold tabular-nums transition-colors outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus)] disabled:opacity-50 ${on ? "bg-[var(--surface)] text-[var(--text)] shadow-sm" : "text-[var(--muted)] hover:text-[var(--text)]"}`}>
            {p.label}
          </button>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ chart */

export type ChartPoint = { index: number; date: string; close: number; change: Change | null; changeLabel: string };

export type PriceChartProps = {
  data: Bar[];
  currency: string;
  period: Period;
  /** Previous session's close: drawn as a dashed line on 1D and used for the 1D colour and readout. */
  previousClose?: number | null;
  loading?: boolean;
  /** Truthy when the prices failed to load; a string is shown as the detail line. */
  error?: string | boolean | null;
  onRetry?: () => void;
  /** Shows the 1D–5Y switcher in the chart header when given. */
  onPeriodChange?: (p: Period) => void;
  /** Lets the page show the hovered price in its big number. Called with null when the crosshair goes away. */
  onActivePointChange?: (p: ChartPoint | null) => void;
  /** Used for the time zone in the readout and the accessible summary. */
  symbol?: string;
  /** Show the period change line above the chart (default true). Pages with their own big readout can turn it off. */
  summary?: boolean;
  /** Show the price and time readout above the crosshair (default true). Off when the page's big price follows
   *  the crosshair through onActivePointChange; the plot then starts higher. */
  readout?: boolean;
  className?: string;
};

const X_AXIS_H = 28;
const READOUT_H = 48; // the strip above the plot where the crosshair readout sits
const NO_READOUT_H = 8; // headroom above the plot when the page shows the readout itself

export function PriceChart({ data, currency, period, previousClose, loading, error, onRetry, onPeriodChange, onActivePointChange, symbol, summary: showSummary = true, readout = true, className = "" }: PriceChartProps) {
  const readoutH = readout ? READOUT_H : NO_READOUT_H;
  const colors = useThemeColors();
  const reduced = usePrefersReducedMotion();
  const gradientId = `pc-fill-${useId().replace(/:/g, "")}`;
  const descId = useId();
  const boxRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  // The crosshair belongs to one data set: a new period or symbol starts without one.
  const [cross, setCross] = useState<{ data: Bar[]; index: number } | null>(null);
  const [announced, setAnnounced] = useState<{ key: string; text: string } | null>(null);

  useLayoutEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setSize({ w: Math.round(e.contentRect.width), h: Math.round(e.contentRect.height) }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const points = useMemo(() => data.filter((b) => Number.isFinite(b.Close)), [data]);
  const n = points.length;
  const active = cross && cross.data === data ? cross.index : null;
  const setActive = useCallback((i: number | null) => setCross(i == null ? null : { data, index: i }), [data]);

  const zone = symbol ? exchangeFor(symbol).zoneLabel : undefined;
  const usePrev = period === "1d" && previousClose != null && Number.isFinite(previousClose);
  const baseline = usePrev ? (previousClose as number) : n ? points[0].Close : null;
  const overall = periodChange(points, usePrev ? previousClose : null);
  const lineColor = overall?.direction === "up" ? colors["--gain"] : overall?.direction === "down" ? colors["--loss"] : colors["--muted"];
  const sinceLabel = usePrev ? "vs previous close" : n ? `since ${formatBarTime(points[0].Date, period).replace(/^\w{3}, /, "").replace(/ · .*$/, "")}` : "";

  // Y domain: data range (plus the previous close on 1D), padded, with round tick values.
  const yAxis = useMemo(() => {
    if (!n) return null;
    let lo = Infinity, hi = -Infinity;
    for (const p of points) { lo = Math.min(lo, p.Close); hi = Math.max(hi, p.Close); }
    if (usePrev) { lo = Math.min(lo, previousClose as number); hi = Math.max(hi, previousClose as number); }
    const pad = (hi - lo || Math.abs(hi) * 0.01 || 1) * 0.08;
    const { ticks, step } = niceTicks(lo - pad, hi + pad, size.h && size.h < 300 ? 3 : 4);
    const labels = ticks.map((t) => formatAxisPrice(t, currency, step));
    const width = Math.max(44, Math.min(84, Math.max(...labels.map((l) => l.length)) * 7 + 14));
    return { domain: [lo - pad, hi + pad] as [number, number], ticks, step, width };
  }, [points, n, usePrev, previousClose, currency, size.h]);

  const plotW = Math.max(0, size.w - (yAxis?.width ?? 56));
  const xTicks = useMemo(() => timeTicks(points.map((p) => p.Date), period, Math.max(2, Math.floor(plotW / 84))), [points, period, plotW]);
  const tickLabel = useMemo(() => new Map(xTicks.map((t) => [t.index, t.label])), [xTicks]);

  const pointAt = useCallback((i: number | null): ChartPoint | null => {
    if (i == null || i < 0 || i >= n) return null;
    const p = points[i];
    const ch = changeBetween(baseline, p.Close);
    return { index: i, date: p.Date, close: p.Close, change: ch, changeLabel: sinceLabel };
  }, [points, n, baseline, sinceLabel]);
  const activePoint = pointAt(active);

  useEffect(() => { onActivePointChange?.(activePoint); }, [activePoint?.index, data]); // eslint-disable-line react-hooks/exhaustive-deps

  // Screen readers: announce the value once the crosshair rests for a moment.
  const pointKey = activePoint ? `${activePoint.date}|${activePoint.close}` : "";
  useEffect(() => {
    if (!activePoint) return;
    const text = `${formatPrice(activePoint.close, currency)}, ${formatBarTime(activePoint.date, period, zone)}${activePoint.change ? `, ${formatChange(activePoint.change.abs, activePoint.change.pct)} ${sinceLabel}` : ""}`;
    const t = setTimeout(() => setAnnounced({ key: pointKey, text }), 250);
    return () => clearTimeout(t);
  }, [pointKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const announce = announced && announced.key === pointKey ? announced.text : "";

  const indexFromX = (clientX: number) => {
    const el = boxRef.current;
    if (!el || n < 2 || plotW <= 0) return null;
    const x = clientX - el.getBoundingClientRect().left;
    return Math.max(0, Math.min(n - 1, Math.round((x / plotW) * (n - 1))));
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === "touch" && !e.currentTarget.hasPointerCapture(e.pointerId)) return;
    setActive(indexFromX(e.clientX));
  };
  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    pointerFocus.current = true; // the focus this press causes must not bring back the crosshair after pointerup
    if (e.pointerType !== "mouse") e.currentTarget.setPointerCapture(e.pointerId);
    setActive(indexFromX(e.clientX));
  };
  const onPointerEnd = (e: PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== "mouse" || e.type === "pointerleave") setActive(null);
  };
  // Keyboard focus shows the latest bar; focus from a tap or click doesn't (the pointer handlers own the crosshair).
  const pointerFocus = useRef(false);
  const onFocus = () => {
    if (!pointerFocus.current && active == null) setActive(n - 1);
    pointerFocus.current = false;
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (n < 2) return;
    const cur = active ?? n - 1;
    const step = e.shiftKey ? 10 : 1;
    const next = e.key === "ArrowLeft" ? cur - step : e.key === "ArrowRight" ? cur + step : e.key === "Home" ? 0 : e.key === "End" ? n - 1 : e.key === "Escape" ? null : undefined;
    if (next === undefined) return;
    e.preventDefault();
    setActive(next === null ? null : Math.max(0, Math.min(n - 1, next)));
  };

  const state: "loading" | "error" | "empty" | "ready" = loading ? "loading" : error ? "error" : n < 2 ? "empty" : "ready";
  const periodLong = PERIODS.find((p) => p.value === period)?.long ?? period;
  const summary = state === "ready" && overall
    ? `${symbol ? `${symbol} ` : ""}price, ${periodLong}: ${formatPrice(points[0].Close, currency)} to ${formatPrice(points[n - 1].Close, currency)}, ${formatPct(overall.pct)} ${sinceLabel}.`
    : "";
  const plotH = Math.max(0, size.h - X_AXIS_H - readoutH);

  // Readout position: centred on the crosshair, kept inside the plot.
  const READOUT_W = 236;
  const crossX = active != null && n > 1 ? (active / (n - 1)) * plotW : 0;
  const readoutLeft = Math.max(0, Math.min(plotW - READOUT_W, crossX - READOUT_W / 2));

  return (
    <div className={`flex flex-col gap-3 ${className}`}>
      {(onPeriodChange || (showSummary && state === "ready" && overall)) && (
        <div className="flex min-h-9 flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <p className="text-sm text-[var(--muted)] tabular-nums" aria-hidden={state !== "ready"}>
            {showSummary && state === "ready" && overall && (
              <>
                <span className="font-medium text-[var(--text)]">{periodLong}</span>
                <span className="mx-1.5 text-[var(--subtle)]">·</span>
                <span className="font-semibold" style={{ color: lineColor }}>{formatPct(overall.pct)}</span>
                <span className="ml-1.5">{sinceLabel}</span>
              </>
            )}
          </p>
          {onPeriodChange && <PeriodSwitcher value={period} onChange={onPeriodChange} disabled={loading} />}
        </div>
      )}

      {/* Fixed height for every state, so switching periods never moves the page. */}
      <div ref={boxRef} className="relative h-[300px] w-full select-none sm:h-[380px] lg:h-[420px]" style={{ fontVariantNumeric: "tabular-nums" }}>
        {state === "loading" && <ChartSkeleton reduced={reduced} top={readoutH + 6} />}

        {state === "error" && (
          <ChartMessage title="Prices failed to load" detail={typeof error === "string" ? error : "The price service didn't answer. Check that the API is running, then try again."}>
            {onRetry && (
              <button type="button" onClick={onRetry}
                className="mt-4 rounded-lg bg-[var(--accent)] px-3.5 py-2 text-sm font-semibold text-[var(--accent-fg)] outline-none transition-opacity hover:opacity-90 focus-visible:ring-2 focus-visible:ring-[var(--focus)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--surface)]">
                Try again
              </button>
            )}
          </ChartMessage>
        )}

        {state === "empty" && (
          <ChartMessage title="No trading data for this period"
            detail={period === "1d" ? "The market may not have opened yet today. Try 5D to see the last sessions." : "Yahoo Finance returned no prices for this range."} />
        )}

        {state === "ready" && yAxis && size.w > 0 && plotH > 0 && (
          <div
            role="group" aria-roledescription="chart" aria-label={`${summary} Use the left and right arrow keys to read prices.`} aria-describedby={descId}
            tabIndex={0} onKeyDown={onKeyDown} onFocus={onFocus} onBlur={() => { pointerFocus.current = false; setActive(null); }}
            onPointerMove={onPointerMove} onPointerDown={onPointerDown} onPointerUp={onPointerEnd} onPointerCancel={onPointerEnd} onPointerLeave={onPointerEnd}
            className="absolute inset-0 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus)] focus-visible:ring-offset-4 focus-visible:ring-offset-[var(--surface)]"
            style={{ touchAction: "pan-y", cursor: "crosshair" }}>
            {/* Readout strip above the plot */}
            <div className="pointer-events-none absolute top-0" style={{ left: 0, width: plotW, height: readoutH }} aria-hidden="true">
              {readout && activePoint && (
                <div className="absolute top-0 flex flex-col items-start" style={{ left: readoutLeft, width: READOUT_W, transition: reduced ? "none" : "left 60ms linear" }}>
                  <div className="flex items-baseline gap-2 whitespace-nowrap">
                    <span className="text-[15px] font-semibold text-[var(--text)]">{formatPrice(activePoint.close, currency)}</span>
                    {activePoint.change && (
                      <span className="text-xs font-medium" style={{ color: activePoint.change.direction === "up" ? colors["--gain"] : activePoint.change.direction === "down" ? colors["--loss"] : colors["--muted"] }}>
                        {formatChange(activePoint.change.abs, activePoint.change.pct)}
                      </span>
                    )}
                  </div>
                  <span className="mt-0.5 whitespace-nowrap text-xs text-[var(--muted)]">{formatBarTime(activePoint.date, period, zone)}</span>
                </div>
              )}
            </div>

            <AreaChart width={size.w} height={size.h - readoutH} data={points.map((p, i) => ({ i, close: p.Close }))}
              margin={{ top: 6, right: 0, bottom: 0, left: 0 }} accessibilityLayer={false}
              style={{ position: "absolute", top: readoutH, left: 0 }}>
              <defs>
                <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={lineColor} stopOpacity={0.2} />
                  <stop offset="100%" stopColor={lineColor} stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid vertical={false} stroke={colors["--border"]} strokeOpacity={0.8} />
              <XAxis dataKey="i" type="number" domain={[0, n - 1]} ticks={xTicks.map((t) => t.index)} interval={0}
                height={X_AXIS_H} axisLine={false} tickLine={false} allowDataOverflow
                tick={({ x: rawX, y: rawY, payload }: XAxisTickContentProps) => {
                  const x = Number(rawX), y = Number(rawY);
                  const anchor = x < 28 ? "start" : x > plotW - 28 ? "end" : "middle";
                  return <text x={x} y={y + 12} textAnchor={anchor} fill={colors["--muted"]} fontSize={11}>{tickLabel.get(payload.value) ?? ""}</text>;
                }} />
              <YAxis orientation="right" type="number" domain={yAxis.domain} ticks={yAxis.ticks} width={yAxis.width} allowDataOverflow
                axisLine={false} tickLine={false} tick={{ fill: colors["--muted"], fontSize: 11 }}
                tickFormatter={(v: number) => formatAxisPrice(v, currency, yAxis.step)} />
              {usePrev && (
                <ReferenceLine y={previousClose as number} stroke={colors["--subtle"]} strokeDasharray="3 4" strokeWidth={1} ifOverflow="extendDomain"
                  label={{ value: `Prev close ${formatPrice(previousClose as number, currency)}`, position: "insideBottomLeft", fill: colors["--muted"], fontSize: 11, offset: 6 }} />
              )}
              <Area type="linear" dataKey="close" stroke={lineColor} strokeWidth={2} fill={`url(#${gradientId})`} fillOpacity={1}
                dot={false} activeDot={false} isAnimationActive={false} strokeLinejoin="round" strokeLinecap="round" />
              {activePoint && <ReferenceLine x={activePoint.index} stroke={colors["--subtle"]} strokeWidth={1} />}
              {activePoint && <ReferenceDot x={activePoint.index} y={activePoint.close} r={4.5} fill={lineColor} stroke={colors["--surface"]} strokeWidth={2} />}
            </AreaChart>
          </div>
        )}
        <p id={descId} className="sr-only">{summary}</p>
        <p className="sr-only" aria-live="polite" aria-atomic="true">{announce}</p>
      </div>
    </div>
  );
}

function ChartSkeleton({ reduced, top = 54 }: { reduced: boolean; top?: number }) {
  return (
    <div className="absolute inset-0" role="status" aria-busy="true" aria-label="Loading prices">
      <div className="absolute inset-x-0 bottom-[28px] flex flex-col justify-between pr-14" style={{ top }}>
        {[0, 1, 2, 3].map((i) => <div key={i} className="h-px w-full bg-[var(--border)] opacity-70" />)}
      </div>
      <div className={`absolute inset-x-0 bottom-[28px] mr-14 rounded-md bg-[var(--surface-2)] opacity-60 ${reduced ? "" : "animate-pulse"}`} style={{ top }} />
      <div className="absolute right-0 flex w-12 flex-col justify-between" style={{ top, height: `calc(100% - ${top + 28}px)` }}>
        {[0, 1, 2, 3].map((i) => <div key={i} className={`h-2.5 w-10 rounded bg-[var(--surface-2)] ${reduced ? "" : "animate-pulse"}`} />)}
      </div>
      <span className="sr-only">Loading prices…</span>
    </div>
  );
}

function ChartMessage({ title, detail, children }: { title: string; detail: string; children?: React.ReactNode }) {
  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center rounded-lg border border-dashed border-[var(--border)] px-6 text-center" role="status">
      <p className="text-sm font-semibold text-[var(--text)]">{title}</p>
      <p className="mt-1 max-w-sm text-sm text-[var(--muted)]">{detail}</p>
      {children}
    </div>
  );
}

export default PriceChart;
