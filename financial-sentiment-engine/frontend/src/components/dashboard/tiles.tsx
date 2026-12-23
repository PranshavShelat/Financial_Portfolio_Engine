// The summary tiles above the feed. Every number comes from /api/sentiments or /health.
import { useId } from "react";
import Link from "next/link";
import { AlertTriangle, CheckCircle2, HelpCircle } from "lucide-react";
import { cn, Panel, SentimentBadge } from "@/components/ui";
import { stockHref } from "@/components/shell";
import { sentimentWord } from "@/lib/format";
import type { Health, SentimentLabel } from "@/lib/types";
import type { PulseSummary } from "./model";
import type { ModelState } from "./usePulse";
import { RowTime } from "./RowTime";

export function Tile({ title, className, children }: { title: string; className?: string; children: React.ReactNode }) {
  const id = useId();
  return (
    <Panel aria-labelledby={id} className={cn("flex min-w-0 flex-col gap-3 p-4", className)}>
      <h2 id={id} className="text-xs font-medium text-muted">{title}</h2>
      {children}
    </Panel>
  );
}

const ORDER: SentimentLabel[] = ["bullish", "neutral", "bearish"];
const BAR: Record<SentimentLabel, string> = { bullish: "bg-bull", neutral: "bg-neutral", bearish: "bg-bear" };
const TEXT: Record<SentimentLabel, string> = { bullish: "text-bull", neutral: "text-neutral", bearish: "text-bear" };
/** Whole percentages that add up to 100 (largest remainder: the leftover points go to the biggest fractions). */
function splitPercents(split: Record<SentimentLabel, number>, of: number): Record<SentimentLabel, number> {
  const out = { bullish: 0, neutral: 0, bearish: 0 };
  if (!of) return out;
  const exact = ORDER.map((l) => ({ l, v: (split[l] / of) * 100 }));
  for (const e of exact) out[e.l] = Math.floor(e.v);
  let left = 100 - ORDER.reduce((n, l) => n + out[l], 0);
  for (const e of [...exact].sort((a, b) => (b.v % 1) - (a.v % 1))) if (left-- > 0) out[e.l] += 1;
  return out;
}

/** Bullish / neutral / bearish among graded headlines: one proportional bar, then each word with its count. */
export function SplitTile({ s, className }: { s: PulseSummary; className?: string }) {
  const pct = splitPercents(s.split, s.graded);
  return (
    <Tile title="Sentiment split" className={className}>
      {s.graded === 0 ? (
        <p className="text-sm text-muted">No graded headlines right now, so there is no split to show.</p>
      ) : (
        <>
          <div className="flex h-2.5 w-full gap-0.5 overflow-hidden rounded-full bg-surface-2" aria-hidden>
            {ORDER.map((l) => s.split[l] > 0 && (
              <span key={l} className={cn("h-full transition-[width] duration-500 ease-out first:rounded-l-full last:rounded-r-full", BAR[l])}
                style={{ width: `${(s.split[l] / s.graded) * 100}%` }} />
            ))}
          </div>
          <dl className="grid grid-cols-3 gap-3">
            {ORDER.map((l) => (
              <div key={l} className="min-w-0">
                <dt className={cn("text-sm font-semibold", TEXT[l])}>{sentimentWord[l]}</dt>
                <dd className="num mt-0.5 text-stat font-semibold text-text">{s.split[l]}</dd>
                <dd className="num text-xs text-subtle">{pct[l]}%</dd>
                {s.splitSymbols[l].length > 0 && (
                  <dd className="mt-2 hidden text-xs leading-5 text-muted sm:block">
                    <span className="sr-only">Tickers: </span>{s.splitSymbols[l].join(", ")}
                  </dd>
                )}
              </div>
            ))}
          </dl>
          <p className="mt-auto text-xs text-subtle">Of <span className="num">{s.graded}</span> graded {s.graded === 1 ? "headline" : "headlines"}, one per asset.</p>
        </>
      )}
    </Tile>
  );
}

/** The graded headline the model was most sure about, and any others tied at the same score. */
export function TopCallTile({ s, now, className }: { s: PulseSummary; now: number; className?: string }) {
  const t = s.top;
  return (
    <Tile title="Highest confidence" className={className}>
      {!t ? (
        <p className="text-sm text-muted">Nothing graded yet.</p>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Link href={stockHref(t.row.symbol)} className="min-w-0 truncate text-lg font-semibold text-text hover:text-accent">
              {t.row.symbol}{t.row.name && <span className="ml-2 text-sm font-normal text-subtle">{t.row.name}</span>}
            </Link>
            <SentimentBadge label={t.row.label} score={t.row.score} />
          </div>
          <p className="line-clamp-3 text-sm text-text">{t.row.headline}</p>
          <p className="mt-auto text-xs text-subtle">
            {t.row.provider && <>{t.row.provider} · </>}<RowTime row={t.row} now={now} />
            {t.tied.length > 0 && (
              <> · tied with {t.tied.slice(0, 3).map((r) => r.symbol).join(", ")}{t.tied.length > 3 && ` and ${t.tied.length - 3} more`}</>
            )}
          </p>
        </>
      )}
    </Tile>
  );
}

/** How many tracked assets have a graded headline, and why the rest don't. */
export function CoverageTile({ s, className }: { s: PulseSummary; className?: string }) {
  return (
    <Tile title="Assets graded" className={className}>
      <p className="text-text">
        <span className="num text-stat font-semibold">{s.graded}</span>
        <span className="num text-sm text-muted"> of {s.total}</span>
      </p>
      <ul className="flex flex-col gap-0.5 text-xs text-subtle">
        <li><span className="num">{s.noNews}</span> no recent news</li>
        {s.offline > 0 && <li><span className="num">{s.offline}</span> waiting for the model</li>}
      </ul>
    </Tile>
  );
}

const MODEL: Record<ModelState, { word: string; icon: typeof CheckCircle2; tone: string }> = {
  connected: { word: "Connected", icon: CheckCircle2, tone: "text-muted" },
  unreachable: { word: "Unreachable", icon: AlertTriangle, tone: "text-loss" },
  unknown: { word: "Status unknown", icon: HelpCircle, tone: "text-subtle" },
};

/** Whether Llama 3 (through Ollama) can grade right now, from /health. */
export function ModelTile({ model, health, className }: { model: ModelState; health: Health | "failed" | null; className?: string }) {
  const m = health === null ? { word: "Checking…", icon: HelpCircle, tone: "text-subtle" } : MODEL[model];
  const Icon = m.icon;
  const h = health && health !== "failed" ? health : null;
  return (
    <Tile title="Grading model" className={className}>
      <p className="flex items-center gap-2 text-text">
        <Icon className={cn("size-5 shrink-0", m.tone)} aria-hidden />
        <span className="text-lg font-semibold">{m.word}</span>
      </p>
      <p className="text-xs text-subtle">
        {health === "failed" ? "Couldn't read /health." : h ? <>Llama 3 via Ollama · database {h.db}</> : "Llama 3 via Ollama"}
      </p>
    </Tile>
  );
}
