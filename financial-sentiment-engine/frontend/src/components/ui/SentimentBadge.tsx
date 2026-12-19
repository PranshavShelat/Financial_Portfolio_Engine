import { sentimentOf, sentimentWord } from "@/lib/format";
import type { SentimentLabel } from "@/lib/types";
import { cn } from "./cn";

const tone: Record<SentimentLabel, { text: string; soft: string; bar: string }> = {
  bullish: { text: "text-bull", soft: "bg-bull-soft", bar: "bg-bull" },
  bearish: { text: "text-bear", soft: "bg-bear-soft", bar: "bg-bear" },
  neutral: { text: "text-neutral", soft: "bg-neutral-soft", bar: "bg-neutral" },
};

export interface SentimentBadgeProps {
  label: string | null | undefined;
  /** Model confidence 1–100. Omit to show the word only. */
  score?: number | null;
  size?: "sm" | "md";
  /** "inline" shows "confidence 85" next to the meter; "compact" only the number. */
  scoreStyle?: "inline" | "compact";
  className?: string;
}

/**
 * Sentiment is never shown by colour alone and never with price arrows: the word, then a small confidence meter.
 * Its own hues (sky / amber / slate) keep it apart from green/red price changes.
 */
export function SentimentBadge({ label, score, size = "md", scoreStyle = "inline", className }: SentimentBadgeProps) {
  const s = sentimentOf(label);
  const t = tone[s];
  const pct = score == null ? null : Math.max(0, Math.min(100, Math.round(score)));
  const title = pct == null ? `${sentimentWord[s]} sentiment` : `${sentimentWord[s]}, model confidence ${pct} out of 100`;
  return (
    <span className={cn("inline-flex items-center gap-2 whitespace-nowrap", className)} title={title}>
      <span className={cn("inline-flex items-center rounded-sm font-semibold", t.soft, t.text, size === "sm" ? "px-1.5 py-0.5 text-xs" : "px-2 py-0.5 text-sm")}>
        {sentimentWord[s]}
      </span>
      {pct != null && (
        <span className="inline-flex items-center gap-1.5 text-xs text-muted">
          <span className="relative h-1.5 w-10 overflow-hidden rounded-full bg-surface-2 ring-1 ring-inset ring-border" aria-hidden>
            <span className={cn("absolute inset-y-0 left-0 rounded-full", t.bar)} style={{ width: `${pct}%` }} />
          </span>
          <span className="num">
            {scoreStyle === "inline" ? <>confidence {pct}</> : <><span className="sr-only">confidence </span>{pct}</>}
          </span>
        </span>
      )}
    </span>
  );
}
