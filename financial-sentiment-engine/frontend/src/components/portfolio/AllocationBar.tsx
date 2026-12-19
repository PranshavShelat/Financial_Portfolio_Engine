import { formatMoney, formatPercent } from "@/lib/format";
import type { Slice } from "./model";

// Neutral steps (text ink mixed into the surface), darkest/lightest first: allocation is identity, not gain or loss,
// so it stays out of green/red and the action accent. The legend names every part, so colour is never the only cue.
const STEPS = [88, 66, 50, 36, 26, 18];
const fill = (i: number) => `color-mix(in srgb, var(--text) ${STEPS[i % STEPS.length]}%, var(--surface))`;

/** One currency's allocation: a thin segmented bar plus a legend with each part's share and amount. */
export function AllocationBar({ slices, currency, label }: { slices: Slice[]; currency: string; label: string }) {
  const summary = slices.map((s) => `${s.label} ${formatPercent(s.share, { signed: false, digits: 1 })}`).join(", ");
  return (
    <figure className="flex flex-col gap-3">
      <figcaption className="text-xs text-subtle">{label}</figcaption>
      <div role="img" aria-label={`${label}: ${summary}`} className="flex h-2 w-full gap-0.5 overflow-hidden rounded-full">
        {slices.map((s, i) => (
          <div key={s.key} title={`${s.label}: ${formatPercent(s.share, { signed: false, digits: 1 })} · ${formatMoney(s.amount, currency)}`}
            className="h-full min-w-0.5 first:rounded-l-full last:rounded-r-full" style={{ width: `${s.share}%`, background: fill(i) }} />
        ))}
      </div>
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-x-4 gap-y-1.5 text-sm">
        {slices.map((s, i) => (
          <li key={s.key} className="flex min-w-0 items-center gap-2">
            <span aria-hidden className="size-2.5 shrink-0 rounded-[3px]" style={{ background: fill(i) }} />
            <span className="truncate font-medium text-text">{s.label}</span>
            <span className="num ml-auto text-muted">{formatPercent(s.share, { signed: false, digits: 1 })}</span>
          </li>
        ))}
      </ul>
    </figure>
  );
}
