"use client";
import { useMemo, useState } from "react";
import { AnimatePresence } from "framer-motion";
import { SearchX } from "lucide-react";
import { Button, EmptyState, Panel, PanelHeader } from "@/components/ui";
import { FeedFilters, type FilterCounts } from "./FeedFilters";
import { FeedRow } from "./FeedRow";
import { matches, type PulseRow, type SentimentFilter } from "./model";

/** Counts for each sentiment option, among the rows the ticker filter leaves. */
function countRows(rows: PulseRow[], query: string): FilterCounts {
  const c: FilterCounts = { all: 0, bullish: 0, neutral: 0, bearish: 0, offline: 0, "no-news": 0 };
  for (const r of rows) {
    if (!matches(r, "all", query)) continue;
    c.all++;
    if (r.status === "graded") c[r.label]++;
    else c[r.status]++;
  }
  return c;
}

export function Feed({ rows, now }: { rows: PulseRow[]; now: number }) {
  const [sentiment, setSentiment] = useState<SentimentFilter>("all");
  const [query, setQuery] = useState("");
  const counts = useMemo(() => countRows(rows, query), [rows, query]);
  const shown = useMemo(() => rows.filter((r) => matches(r, sentiment, query)), [rows, sentiment, query]);
  const filtered = sentiment !== "all" || query.trim() !== "";

  return (
    <Panel aria-labelledby="pulse-feed-title">
      <PanelHeader id="pulse-feed-title" title="Latest headlines" description="The newest headline the worker found for each tracked asset, with the model's grade." />
      <FeedFilters sentiment={sentiment} onSentiment={setSentiment} query={query} onQuery={setQuery} counts={counts} />
      <p className="px-4 pt-2 text-xs text-subtle" aria-live="polite">
        {filtered ? <>Showing <span className="num">{shown.length}</span> of <span className="num">{rows.length}</span> assets</> : <><span className="num">{rows.length}</span> tracked {rows.length === 1 ? "asset" : "assets"}</>}
      </p>
      {shown.length === 0 ? (
        <EmptyState compact icon={<SearchX />} title="Nothing matches these filters"
          description={query.trim() ? <>No tracked ticker matches “{query.trim()}” with this sentiment.</> : "No asset has this sentiment right now."}
          action={<Button size="sm" variant="secondary" onClick={() => { setSentiment("all"); setQuery(""); }}>Clear filters</Button>} />
      ) : (
        <ul className="divide-y divide-border" aria-label="Headlines">
          <AnimatePresence initial={false} mode="popLayout">
            {shown.map((r) => <FeedRow key={r.symbol} row={r} now={now} />)}
          </AnimatePresence>
        </ul>
      )}
    </Panel>
  );
}
