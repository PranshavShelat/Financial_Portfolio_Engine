import { ChevronDown, ExternalLink } from "lucide-react";
import { Badge, SentimentBadge, Skeleton, cn } from "@/components/ui";
import { formatDateTime, relativeTime } from "@/lib/format";
import type { SentimentView } from "./quote";

/** Latest sentiment for a row: the grade, or why there is none. `onToggle` shows the headline below the row. */
export function SentimentCell({ view, expanded, onToggle, detailId, symbol }: {
  view: SentimentView | "loading";
  expanded: boolean;
  onToggle: () => void;
  detailId: string;
  symbol: string;
}) {
  if (view === "loading") return <Skeleton className="h-5 w-24" />;
  if (view.kind === "pending") return <span className="text-sm text-subtle" title="New stocks are graded within about 5 minutes.">Not graded yet</span>;
  if (view.kind === "unavailable") return <span className="text-sm text-subtle">Sentiment unavailable</span>;
  if (view.kind === "no-news") return <span className="text-sm text-subtle">No headlines yet</span>;

  return (
    <span className="inline-flex flex-wrap items-center justify-end gap-x-2 gap-y-1 sm:justify-start">
      {view.kind === "graded"
        ? <SentimentBadge label={view.row.sentiment_label} score={view.row.sentiment_score} size="sm" scoreStyle="compact" />
        : <Badge>Model offline, sentiment not graded</Badge>}
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={expanded}
        aria-controls={detailId}
        className="inline-flex items-center gap-0.5 rounded-sm px-1 text-xs text-muted hover:text-text"
      >
        Headline<span className="sr-only"> for {symbol}</span>
        <ChevronDown className={cn("size-3.5 transition-transform", expanded && "rotate-180")} aria-hidden />
      </button>
    </span>
  );
}

/** The graded headline: text (linked to the article), publisher, when it was published and graded. */
export function HeadlineDetail({ view }: { view: SentimentView }) {
  if (view.kind !== "graded" && view.kind !== "offline") return null;
  const r = view.row;
  const published = r.news_published_at ?? r.published_at ?? null;
  const url = r.news_url ?? r.url ?? null;
  const provider = r.news_provider ?? r.provider ?? null;
  return (
    <div className="w-full max-w-3xl text-left">
      <p className="text-sm text-text">
        {url ? (
          <a href={url} target="_blank" rel="noopener noreferrer" className="rounded-sm hover:underline">
            {r.news_source}{"\u00a0"}
            <ExternalLink className="inline size-3.5 align-[-2px] text-subtle" aria-hidden />
            <span className="sr-only"> (opens in a new tab)</span>
          </a>
        ) : r.news_source}
      </p>
      <p className="mt-1 text-xs text-subtle">
        {[
          provider,
          published && <time key="p" dateTime={published} title={formatDateTime(published)}>Published {relativeTime(published)}</time>,
          r.created_at && <time key="g" dateTime={r.created_at} title={formatDateTime(r.created_at)}>{view.kind === "graded" ? "Graded" : "Checked"} {relativeTime(r.created_at)}</time>,
        ].filter(Boolean).map((x, i) => <span key={i}>{i > 0 && " · "}{x}</span>)}
      </p>
      {view.kind === "offline" && <p className="mt-1 text-xs text-muted">The model was offline when this headline came in, so it has no grade yet.</p>}
    </div>
  );
}
