import { formatMoney, formatPercent } from "@/lib/format";
import type { Slice } from "./model";

// Each part is coloured by the company's own move today: green up, red down, and the bigger the move the deeper the
// shade (full depth at ±FULL %). No price or previous close, or a flat day, stays neutral grey. The legend spells out
// every share and day change, so colour is never the only cue.
const FULL = 4;
const PALE = { up: "#bfeed5", down: "#f9cbc7" };
const DEEP = { up: "#0a6b3d", down: "#a3211a" };
const NEUTRAL = "color-mix(in srgb, var(--text) 30%, var(--surface))";

export function dayFill(pct: number | null) {
  if (pct == null || Math.abs(pct) < 0.005) return NEUTRAL;
  const dir = pct > 0 ? "up" : "down";
  const depth = Math.round(Math.min(Math.abs(pct) / FULL, 1) * 100);
  return `color-mix(in oklab, ${DEEP[dir]} ${depth}%, ${PALE[dir]})`;
}

const dayText = (pct: number | null) => (pct == null ? "no change data today" : `${formatPercent(pct, { digits: 2 })} today`);

/** One currency's allocation: a thin segmented bar plus a legend with each part's share and today's move. */
export function AllocationBar({ slices, currency, label }: { slices: Slice[]; currency: string; label: string }) {
  const summary = slices
    .map((s) => `${s.label} ${formatPercent(s.share, { signed: false, digits: 1 })}, ${dayText(s.dayPct)}`)
    .join("; ");
  return (
    <figure className="flex flex-col gap-3">
      <figcaption className="text-xs text-subtle">{label} · colour shows today&apos;s move</figcaption>
      <div role="img" aria-label={`${label}: ${summary}`} className="flex h-2.5 w-full gap-0.5 overflow-hidden rounded-full">
        {slices.map((s) => (
          <div key={s.key}
            title={`${s.label}: ${formatPercent(s.share, { signed: false, digits: 1 })} · ${formatMoney(s.amount, currency)} · ${dayText(s.dayPct)}`}
            className="h-full min-w-0.5 first:rounded-l-full last:rounded-r-full" style={{ width: `${s.share}%`, background: dayFill(s.dayPct) }} />
        ))}
      </div>
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] gap-x-4 gap-y-1.5 text-sm">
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
    </figure>
  );
}
