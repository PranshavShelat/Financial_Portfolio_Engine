// Sentiment summary for this stock's headlines: the split by word, the lead label and the mean model confidence.
// Only graded headlines count; when the model is offline the tile says so instead of showing placeholders.
import { CloudOff, Newspaper } from "lucide-react";
import { cn, SentimentBadge, Skeleton } from "@/components/ui";
import { sentimentWord } from "@/lib/format";
import type { SentimentLabel } from "@/lib/types";
import { SENTIMENT_ORDER, summarise, type HeadlineSet } from "./headlines";
import { Tile } from "./Tile";

const BAR: Record<SentimentLabel, string> = { bullish: "bg-bull", neutral: "bg-neutral", bearish: "bg-bear" };
const TEXT: Record<SentimentLabel, string> = { bullish: "text-bull", neutral: "text-neutral", bearish: "text-bear" };

export function SentimentTile({ data, loading, failed, className }: { data: HeadlineSet | undefined; loading: boolean; failed: boolean; className?: string }) {
  const s = data ? summarise(data.items) : null;
  return (
    <Tile title="News sentiment" note={s && s.graded > 0 ? <>Llama 3 on <span className="num">{s.graded}</span> recent {s.graded === 1 ? "headline" : "headlines"}</> : "Graded by Llama 3"} className={className}>
      {!data && loading ? (
        <div className="flex flex-1 flex-col gap-4" aria-hidden>
          <Skeleton className="h-7 w-40" />
          <Skeleton className="h-2.5 w-full rounded-full" />
          <div className="grid grid-cols-3 gap-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-12" />)}</div>
        </div>
      ) : failed || !data || !s ? (
        <Note icon={<Newspaper />} text="Sentiment isn't available because the headlines didn't load." />
      ) : data.noNews ? (
        <Note icon={<Newspaper />} text="No recent headlines for this stock, so there is nothing to grade yet." />
      ) : s.graded === 0 ? (
        data.modelAvailable === false ? (
          <Note icon={<CloudOff />} title="Model offline, sentiment not graded" text="Llama 3 didn't answer, so these headlines have no grade. Start Ollama and reload to grade them." />
        ) : (
          <Note icon={<CloudOff />} title="Sentiment not graded" text="The model's answer couldn't be read, so these headlines have no grade. Reload to try again." />
        )
      ) : (
        <div className="flex flex-1 flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            {s.lead ? (
              <p className="flex items-center gap-2 text-sm text-muted">Mostly <SentimentBadge label={s.lead} /></p>
            ) : (
              <p className="text-sm text-muted"><span className="font-semibold text-text">Mixed</span>: no label leads</p>
            )}
            {s.avgScore != null && (
              <p className="text-xs text-muted">
                Avg. confidence <span className="num text-base font-semibold text-text">{Math.round(s.avgScore)}</span>
                <span className="text-subtle">/100</span>
              </p>
            )}
          </div>
          <div className="flex h-2.5 w-full gap-0.5 overflow-hidden rounded-full bg-surface-2" aria-hidden>
            {SENTIMENT_ORDER.map((l) => s.counts[l] > 0 && (
              <span key={l} className={cn("h-full transition-[width] duration-500 ease-out", BAR[l])} style={{ width: `${(s.counts[l] / s.graded) * 100}%` }} />
            ))}
          </div>
          <dl className="grid grid-cols-3 gap-3">
            {SENTIMENT_ORDER.map((l) => (
              <div key={l} className="min-w-0">
                <dt className={cn("text-sm font-semibold", TEXT[l])}>{sentimentWord[l]}</dt>
                <dd className="num mt-0.5 text-stat font-semibold text-text">{s.counts[l]}</dd>
              </div>
            ))}
          </dl>
          {s.graded < s.total && (
            <p className="text-xs text-subtle"><span className="num">{s.total - s.graded}</span> of <span className="num">{s.total}</span> headlines weren&apos;t graded and aren&apos;t counted.</p>
          )}
        </div>
      )}
    </Tile>
  );
}

function Note({ icon, title, text }: { icon: React.ReactNode; title?: string; text: string }) {
  return (
    <div className="flex flex-1 items-start gap-3">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-md border border-border bg-surface-2 text-muted [&_svg]:size-4" aria-hidden>{icon}</span>
      <div className="min-w-0 text-sm">
        {title && <p className="font-semibold text-text">{title}</p>}
        <p className={cn("text-muted", title && "mt-0.5")}>{text}</p>
      </div>
    </div>
  );
}
