"use client";
import { Search, X } from "lucide-react";
import { Input, SegmentedControl, type SegmentedOption } from "@/components/ui";
import type { SentimentFilter } from "./model";

export type FilterCounts = Record<SentimentFilter, number>;

export interface FeedFiltersProps {
  sentiment: SentimentFilter;
  onSentiment: (v: SentimentFilter) => void;
  query: string;
  onQuery: (v: string) => void;
  counts: FilterCounts;
}

/** Sentiment as a radio group with counts (scrolls inside its own strip on phones) and a ticker text filter. */
export function FeedFilters({ sentiment, onSentiment, query, onQuery, counts }: FeedFiltersProps) {
  const options: SegmentedOption<SentimentFilter>[] = [
    { value: "all", label: "All", count: counts.all },
    { value: "bullish", label: "Bullish", count: counts.bullish },
    { value: "neutral", label: "Neutral", count: counts.neutral },
    { value: "bearish", label: "Bearish", count: counts.bearish },
  ];
  // Only offered when there is something to show (or it is the current choice).
  if (counts.offline || sentiment === "offline") options.push({ value: "offline", label: "Not graded", count: counts.offline });
  if (counts["no-news"] || sentiment === "no-news") options.push({ value: "no-news", label: "No news", count: counts["no-news"] });

  return (
    <div className="flex flex-col gap-2 border-b border-border px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
      <div className="-mx-4 min-w-0 overflow-x-auto px-4 py-1 [scrollbar-width:none] sm:mx-0 sm:px-1">
        <SegmentedControl label="Filter by sentiment" size="sm" options={options} value={sentiment} onChange={onSentiment} />
      </div>
      <div className="relative w-full sm:w-56 sm:shrink-0">
        <label htmlFor="pulse-ticker" className="sr-only">Filter by ticker</label>
        <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-subtle" aria-hidden />
        <Input
          id="pulse-ticker"
          type="search"
          value={query}
          onChange={(e) => onQuery(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Escape" && query) { e.preventDefault(); onQuery(""); } }}
          placeholder="Filter by ticker"
          autoComplete="off"
          spellCheck={false}
          className="h-9 pl-8 pr-8 [&::-webkit-search-cancel-button]:hidden"
        />
        {query && (
          <button type="button" onClick={() => onQuery("")} aria-label="Clear ticker filter"
            className="absolute right-1 top-1/2 flex size-7 -translate-y-1/2 items-center justify-center rounded-sm text-subtle hover:bg-surface-2 hover:text-text">
            <X className="size-4" aria-hidden />
          </button>
        )}
      </div>
    </div>
  );
}
