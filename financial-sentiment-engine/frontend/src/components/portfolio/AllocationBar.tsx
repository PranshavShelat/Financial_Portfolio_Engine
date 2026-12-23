import { formatMoney, formatPercent } from "@/lib/format";
import type { Slice } from "./model";

// Each part is coloured by the company's own move today: green up, red down, and the bigger the move the deeper the
// shade (a square-root scale, full depth at ±FULL %, so small everyday moves still differ). No price or previous close, or a flat day, stays neutral grey. The legend spells out
// every share and day change, so colour is never the only cue.
const FULL = 3;
const PALE = { up: "#a6e6c3", down: "#f5b3ad" };
const DEEP = { up: "#0a6b3d", down: "#a3211a" };
const NEUTRAL = "color-mix(in srgb, var(--text) 30%, var(--surface))";

export function dayFill(pct: number | null) {
  if (pct == null || Math.abs(pct) < 0.005) return NEUTRAL;
  const dir = pct > 0 ? "up" : "down";
  const depth = Math.round(Math.sqrt(Math.min(Math.abs(pct) / FULL, 1)) * 100);
  return `color-mix(in oklab, ${DEEP[dir]} ${depth}%, ${PALE[dir]})`;
}

const dayText = (pct: number | null) => (pct == null ? "no change data today" : `${formatPercent(pct, { digits: 2 })} today`);

const R = 52, STROKE = 18, C = 2 * Math.PI * R;

/** One currency's allocation: a donut whose slices are each holding's share, coloured by today's move, plus a legend. */
export function AllocationBar({ slices, currency, label }: { slices: Slice[]; currency: string; label: string }) {
  const summary = slices
    .map((s) => `${s.label} ${formatPercent(s.share, { signed: false, digits: 1 })}, ${dayText(s.dayPct)}`)
    .join("; ");
  const gap = slices.length > 1 ? 2.5 : 0;
  // Each arc starts where the shares before it end.
  const arcs = slices.map((s, i) => ({
    s,
    len: Math.max((s.share / 100) * C - gap, 0.5),
    offset: -slices.slice(0, i).reduce((sum, p) => sum + (p.share / 100) * C, 0),
  }));
  return (
    <figure className="flex flex-col gap-3">
      <figcaption className="text-xs text-subtle">{label} · colour shows today&apos;s move</figcaption>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-4">
        <svg viewBox="0 0 128 128" role="img" aria-label={`${label}: ${summary}`} className="size-32 shrink-0">
          <g transform="rotate(-90 64 64)">
            {arcs.map(({ s, len, offset }) => (
              <circle key={s.key} cx="64" cy="64" r={R} fill="none" stroke={dayFill(s.dayPct)} strokeWidth={STROKE}
                strokeDasharray={`${len} ${C - len}`} strokeDashoffset={offset}>
                <title>{`${s.label}: ${formatPercent(s.share, { signed: false, digits: 1 })} · ${formatMoney(s.amount, currency)} · ${dayText(s.dayPct)}`}</title>
              </circle>
            ))}
          </g>
          <text x="64" y="61" textAnchor="middle" className="fill-text text-[15px] font-semibold">{currency}</text>
          <text x="64" y="79" textAnchor="middle" className="fill-subtle text-[11px]">
            {slices.length} {slices.length === 1 ? "part" : "parts"}
          </text>
        </svg>
        <ul className="grid min-w-[12rem] flex-1 gap-y-1.5 text-sm">
          {slices.map((s) => (
            <li key={s.key} className="flex min-w-0 items-center gap-2">
              <span aria-hidden className="size-2.5 shrink-0 rounded-[3px]" style={{ background: dayFill(s.dayPct) }} />
              <span className="truncate font-medium text-text">{s.label}</span>
              <span className="num ml-auto text-muted">{formatPercent(s.share, { signed: false, digits: 1 })}</span>
              <span className={`num w-14 text-right text-xs ${s.dayPct == null || Math.abs(s.dayPct) < 0.005 ? "text-subtle" : s.dayPct > 0 ? "text-gain" : "text-loss"}`}>
                {s.dayPct == null ? "—" : formatPercent(s.dayPct, { digits: 2 })}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </figure>
  );
}
