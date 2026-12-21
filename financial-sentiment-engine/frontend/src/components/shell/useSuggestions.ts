"use client";
import { useEffect, useState } from "react";
import { api, isAbort } from "@/lib/api";
import type { Suggestion } from "@/lib/types";

export type SuggestStatus = "idle" | "loading" | "ready" | "error";

/** Ticker suggestions from /api/suggestions, debounced, cancelling stale requests. */
export function useSuggestions(query: string, delay = 250) {
  const q = query.trim();
  const [result, setResult] = useState<{ q: string; items: Suggestion[]; status: SuggestStatus }>({ q: "", items: [], status: "idle" });

  useEffect(() => {
    if (!q) return;
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      try {
        const items = await api.suggestions(q, ctrl.signal);
        setResult({ q, items, status: "ready" });
      } catch (e) {
        if (!isAbort(e)) setResult({ q, items: [], status: "error" });
      }
    }, delay);
    return () => { clearTimeout(t); ctrl.abort(); };
  }, [q, delay]);

  if (!q) return { items: [] as Suggestion[], status: "idle" as SuggestStatus };
  // The last result belongs to an older query: show nothing selectable until this one answers,
  // so arrows/Enter/click can't pick a stock from the previous search.
  if (result.q !== q) return { items: [] as Suggestion[], status: "loading" as SuggestStatus };
  return { items: result.items, status: result.status };
}
