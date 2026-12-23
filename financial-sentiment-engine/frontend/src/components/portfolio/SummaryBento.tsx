import Link from "next/link";
import { Delta, cn } from "@/components/ui";
import { stockHref } from "@/components/shell";
import { formatMoney } from "@/lib/format";
import { AllocationBar, dayFill } from "./AllocationBar";
import { allocation, extremes, movers, type CurrencyGroup, type Holding } from "./model";
import type { ExchangeStatus } from "./usePortfolio";

function Tile({ label, className, children, footer }: { label: string; className?: string; children: React.ReactNode; footer?: React.ReactNode }) {
  return (
    <section className={cn("flex flex-col gap-3 rounded-lg border border-border bg-surface p-4 sm:p-5", className)} aria-label={label}>
      <h3 className="text-sm font-medium text-muted">{label}</h3>
      <div className="flex flex-1 flex-col gap-4">{children}</div>
      {footer && <div className="text-xs text-subtle">{footer}</div>}
    </section>
  );
}

const tickers = (hs: Holding[]) => hs.map((h) => h.ticker).join(", ");
const Unavailable = ({ children = "Unavailable" }: { children?: React.ReactNode }) => <p className="text-stat font-semibold text-subtle">{children}</p>;

/** "Today" while the market is open, else the session the change belongs to. */
function dayCaption(group: CurrencyGroup, statusFor: (t: string) => ExchangeStatus | null) {
  const statuses = [...new Map(group.holdings.map((h) => statusFor(h.ticker)).filter((s): s is ExchangeStatus => !!s).map((s) => [s.key, s])).values()];
  if (!statuses.length) return "vs previous close";
  if (statuses.some((s) => s.state.status === "open")) return "Today, vs previous close";
  const day = statuses[0].state.asOfLabel.split(",")[0];
  return day ? `Last session (${day}), vs the close before` : "Last session, vs the close before";
}

export function SummaryBento({ groups, statusFor }: { groups: CurrencyGroup[]; statusFor: (t: string) => ExchangeStatus | null }) {
  const multi = groups.length > 1;
  const all = groups.flatMap((g) => g.holdings);
  const ext = extremes(all);
  const moves = movers(all);
  const maxMove = Math.max(...moves.map((m) => Math.abs(m.pct)), 0.01);
  const hasDay = groups.some((g) => g.day != null);
  // Every currency with a holding gets a bar, even a single holding (100%): money is never added across currencies,
  // so a one-stock INR portfolio still deserves its own line next to the USD one.
  const allocs = groups.map((g) => ({ g, a: allocation(g) })).filter(({ a }) => a.slices.length >= 1);
  const showAlloc = allocs.reduce((n, { a }) => n + a.slices.length, 0) >= 2;
    // Row two shares 12 columns between the tiles the data supports.
  const row2 = [hasDay && "day", ext && "ext", showAlloc && "alloc"].filter(Boolean) as string[];
  const SPANS: Record<number, string[]> = { 1: ["lg:col-span-12"], 2: ["lg:col-span-5", "lg:col-span-7"], 3: ["lg:col-span-4", "lg:col-span-3", "lg:col-span-5"] };
  // On two columns: a lone tile or the third tile takes the full width.
  const span = (k: string) => cn(SPANS[row2.length]?.[row2.indexOf(k)], (row2.length === 1 || (row2.length === 3 && k === "alloc")) && "sm:col-span-2");
  const head = (g: CurrencyGroup) => multi && <p className="text-xs font-medium text-subtle">{g.currency} · {g.holdings.length} {g.holdings.length === 1 ? "holding" : "holdings"}</p>;

  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-12">
      <Tile
        label="Total value"
        className="sm:col-span-2 lg:col-span-7"
        footer={multi ? "Each currency is totalled on its own. Amounts aren't converted or added together." : undefined}
      >
        {groups.map((g) => {
          const none = g.unpriced.length === g.holdings.length;
          return (
            <div key={g.currency} className="flex flex-col gap-1">
              {head(g)}
              {none ? <Unavailable /> : <p className="text-display num font-semibold tracking-tight text-text max-sm:text-[2.25rem]">{formatMoney(g.value, g.currency)}</p>}
              <p className="num text-sm text-muted">Cost basis {formatMoney(g.cost, g.currency)}</p>
              {g.unpriced.length > 0 && !none && <p className="text-xs text-subtle">Value leaves out {tickers(g.unpriced)}: price unavailable.</p>}
              {none && <p className="text-xs text-subtle">Prices didn&apos;t load, so value can&apos;t be worked out.</p>}
            </div>
          );
        })}
      </Tile>

      <Tile label="Total profit/loss" className="sm:col-span-2 lg:col-span-5">
        <div className="grid gap-4">
          {groups.map((g) => (
            <div key={g.currency} className="flex flex-col gap-1">
              {head(g)}
              {g.pl == null ? <Unavailable /> : (
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <Delta value={g.pl} kind="money" currency={g.currency} icon={false} className="text-stat font-semibold tracking-tight" />
                  <Delta value={g.plPct} variant="pill" className="text-sm" />
                </div>
              )}
              {g.pl != null && <p className="num text-sm text-muted">On {formatMoney(g.pricedCost, g.currency)} invested</p>}
              {g.pl != null && g.unpriced.length > 0 && <p className="text-xs text-subtle">Leaves out {tickers(g.unpriced)}: price unavailable.</p>}
            </div>
          ))}
        </div>
      </Tile>

      {hasDay && (
        <Tile label="Day change" className={span("day")}>
          {groups.map((g) => (
            <div key={g.currency} className="flex flex-col gap-1">
              {head(g)}
              {g.day == null ? <p className="text-sm text-subtle">Unavailable: no previous close.</p> : (
                <>
                  <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                    <Delta value={g.day.abs} kind="money" currency={g.currency} icon={false} className="text-xl font-semibold" />
                    <Delta value={g.day.pct} className="text-sm" />
                  </div>
                  <p className="text-xs text-subtle">{dayCaption(g, statusFor)}</p>
                  {g.day.excluded.length > 0 && <p className="text-xs text-subtle">Leaves out {tickers(g.day.excluded)}: no price or previous close.</p>}
                </>
              )}
            </div>
          ))}
          {moves.length >= 2 && (
            <div className="mt-auto flex flex-col gap-2 border-t border-border pt-4">
              <p className="text-xs font-medium text-subtle">Biggest moves today</p>
              <ul className="grid grid-cols-[max-content_1fr_auto] items-center gap-x-3 gap-y-2 text-sm">
                {moves.map(({ h, pct }) => (
                  <li key={h.key} className="contents">
                    <Link href={stockHref(h.ticker)} className="truncate font-medium text-text hover:underline">{h.ticker}</Link>
                    <span aria-hidden className="relative h-1.5 rounded-full bg-[color-mix(in_srgb,var(--text)_8%,transparent)]">
                      <span className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${Math.max((Math.abs(pct) / maxMove) * 100, 4)}%`, background: dayFill(pct) }} />
                    </span>
                    <span className="flex items-baseline gap-2">
                      <Delta value={pct} className="text-sm" />
                      {h.day && <Delta value={h.day.abs} kind="money" currency={h.currency} icon={false} className="w-20 text-right text-xs font-normal" />}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Tile>
      )}

      {ext && (
        <Tile label="Best and worst" className={span("ext")} footer="By profit/loss %, since purchase.">
          <div className="flex flex-col gap-5">
            {([["Best", ext.best], ["Worst", ext.worst]] as const).map(([k, list]) => (
              <div key={k} className="flex flex-col gap-2">
                <p className="text-xs font-medium text-subtle">{k}</p>
                <ol className="flex flex-col gap-2.5">
                  {list.map((h, i) => (
                    <li key={h.key} className="flex items-baseline justify-between gap-3">
                      <span className="flex min-w-0 items-baseline gap-2">
                        <span className="num w-3 text-xs text-subtle">{i + 1}</span>
                        <Link href={stockHref(h.ticker)} className="truncate font-semibold text-text hover:underline">{h.ticker}</Link>
                      </span>
                      <span className="flex flex-col items-end">
                        <Delta value={h.plPct} className="font-semibold" />
                        <Delta value={h.pl} kind="money" currency={h.currency} icon={false} className="text-xs font-normal" />
                      </span>
                    </li>
                  ))}
                </ol>
              </div>
            ))}
          </div>
        </Tile>
      )}

      {showAlloc && (
        <Tile label="Allocation" className={span("alloc")}>
          <div className="grid gap-6">
            {allocs.map(({ g, a }) => (
              <AllocationBar
                key={g.currency}
                currency={g.currency}
                slices={a.slices}
                label={`${multi ? `${g.currency} holdings, ` : ""}by ${a.basis === "value" ? "market value" : "cost basis (some prices are unavailable)"}`}
              />
            ))}
          </div>
        </Tile>
      )}
    </div>
  );
}
