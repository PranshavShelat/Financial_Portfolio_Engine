// Key stats, all derived from prices the API returns: today's 5-minute closes, the last month and the last year of
// daily closes. The quote endpoint has no volume, market cap or intraday high/low, so none are shown.
import { Skeleton } from "@/components/ui";
import { formatMoney } from "@/lib/format";
import { change, exchangeFor, formatWallTime, type Bar, type StockOverview } from "@/lib/market";
import { Delta } from "@/components/ui";
import { Tile } from "./Tile";

type Range = { lo: number; hi: number };

function rangeOf(bars: Bar[], extra: number | null): Range | null {
  let lo = Infinity, hi = -Infinity;
  for (const b of bars) { lo = Math.min(lo, b.Close); hi = Math.max(hi, b.Close); }
  if (extra != null) { lo = Math.min(lo, extra); hi = Math.max(hi, extra); }
  return Number.isFinite(lo) && Number.isFinite(hi) ? { lo, hi } : null;
}

const clock = (mins: number) => formatWallTime({ y: 2000, mo: 1, d: 1, h: Math.floor(mins / 60), mi: mins % 60, hasTime: true }, { date: false });

export function StatsTile({ symbol, overview, year, yearLoading, className }: {
  symbol: string;
  overview: StockOverview | undefined;
  year: Bar[] | undefined;
  yearLoading: boolean;
  className?: string;
}) {
  if (!overview) {
    return (
      <Tile title="Key stats" className={className}>
        <div className="flex flex-col gap-5" aria-hidden>
          {[0, 1].map((i) => <div key={i} className="flex flex-col gap-2"><Skeleton className="h-4 w-24" /><Skeleton className="h-1.5 w-full rounded-full" /></div>)}
          <div className="grid grid-cols-2 gap-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-10" />)}</div>
        </div>
      </Tile>
    );
  }
  const { currency, price } = overview;
  const day = overview.intraday.length > 1 ? rangeOf(overview.intraday, price) : null;
  const yr = year && year.length > 1 ? rangeOf(year, price) : null;
  const month = overview.daily.length > 1 ? change(overview.daily[0].Close, price) : null;
  const yearChange = year && year.length > 1 ? change(year[0].Close, price) : null;
  const session = exchangeFor(symbol).session;
  const zone = exchangeFor(symbol).zoneLabel;

  return (
    <Tile title="Key stats" note="From closing prices: 5-minute today, daily over the year" className={className}>
      <div className="flex flex-col gap-5">
        <RangeRow label="Day range" range={day} price={price} currency={currency} />
        {yearLoading && !year ? (
          <div className="flex flex-col gap-2" aria-hidden><Skeleton className="h-4 w-28" /><Skeleton className="h-1.5 w-full rounded-full" /></div>
        ) : (
          <RangeRow label="52-week range" range={yr} price={price} currency={currency} />
        )}
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 border-t border-border pt-4 text-sm">
          <Stat label="Previous close"><span className="num">{formatMoney(overview.previousClose, currency)}</span></Stat>
          <Stat label="1 month">{month ? <Delta value={month.pct} icon={false} /> : <span className="text-subtle">—</span>}</Stat>
          <Stat label="1 year">{yearChange ? <Delta value={yearChange.pct} icon={false} /> : yearLoading ? <Skeleton className="h-4 w-14" /> : <span className="text-subtle">—</span>}</Stat>
          <Stat label="Trading hours">
            {session ? <span className="num">{clock(session.open)}–{clock(session.close)} {zone}</span> : <span>Around the clock</span>}
          </Stat>
        </dl>
      </div>
    </Tile>
  );
}

function Stat({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-subtle">{label}</dt>
      <dd className="mt-0.5 font-medium text-text">{children}</dd>
    </div>
  );
}

function RangeRow({ label, range, price, currency }: { label: string; range: Range | null; price: number | null; currency: string }) {
  if (!range) {
    return (
      <div>
        <p className="text-xs text-subtle">{label}</p>
        <p className="mt-0.5 text-sm text-muted">Not enough prices yet</p>
      </div>
    );
  }
  const span = range.hi - range.lo;
  const at = price == null ? null : span > 0 ? (price - range.lo) / span : 0.5;
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-xs text-subtle">{label}</p>
        {at != null && <p className="sr-only">Last price is {Math.round(at * 100)}% of the way from low to high.</p>}
      </div>
      <div className="relative mt-2 h-1.5 rounded-full bg-surface-2 ring-1 ring-inset ring-border" aria-hidden>
        {at != null && (
          <>
            <span className="absolute inset-y-0 left-0 rounded-full bg-border-strong" style={{ width: `${at * 100}%` }} />
            <span className="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-surface bg-text shadow-sm" style={{ left: `${at * 100}%` }} />
          </>
        )}
      </div>
      <div className="num mt-1.5 flex justify-between gap-3 text-sm">
        <span><span className="sr-only">Low </span>{formatMoney(range.lo, currency)}</span>
        <span><span className="sr-only">High </span>{formatMoney(range.hi, currency)}</span>
      </div>
    </div>
  );
}
