"use client";
import { useId, useRef, useState } from "react";
import { Check, Loader2, Plus, Search } from "lucide-react";
import { useSuggestions } from "@/components/shell";
import { Button, cn, inputClass } from "@/components/ui";
import type { Suggestion } from "@/lib/types";

export interface QuickAddProps {
  /** Tickers already on the list (upper case). */
  have: ReadonlySet<string>;
  onAdd: (s: Suggestion) => void;
  inputRef?: React.Ref<HTMLInputElement>;
  className?: string;
}

/**
 * "Add a stock" combobox. Suggestions come from /api/suggestions; only a suggested stock can be added, so a typo
 * never lands on the list. Arrows move, Enter adds (the highlighted stock, or the exact symbol typed), Esc closes.
 */
export function QuickAdd({ have, onAdd, inputRef, className }: QuickAddProps) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [hint, setHint] = useState<string | null>(null);
  const blurTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const id = useId();
  const listId = `${id}-list`;
  const hintId = `${id}-hint`;
  const { items, status } = useSuggestions(open ? query : "");
  const q = query.trim();
  const showList = open && q.length > 0;

  const choose = (s: Suggestion) => {
    onAdd(s);
    setQuery("");
    setActive(-1);
    setHint(null);
  };

  const submit = () => {
    if (!q) { setHint("Type a company or symbol, then pick it from the list."); return; }
    const pick = active >= 0 ? items[active] : items.find((s) => s.symbol.toUpperCase() === q.toUpperCase());
    if (pick) return choose(pick);
    if (status === "loading") return setHint("Still searching…");
    if (status === "error") return setHint("Search is unavailable right now, so the symbol can't be checked. Try again in a moment.");
    setOpen(true);
    setHint(items.length ? "Pick a stock from the list." : `No stock matches “${q.toUpperCase()}”.`);
  };

  const onKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setOpen(true); setActive((a) => Math.min(items.length - 1, a + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(-1, a - 1)); }
    else if (e.key === "Enter") { e.preventDefault(); submit(); }
    else if (e.key === "Escape" && open) { e.preventDefault(); setOpen(false); setActive(-1); }
  };

  return (
    <form
      role="search"
      aria-label="Add to watchlist"
      className={cn("relative flex w-full gap-2 sm:w-80", className)}
      onSubmit={(e) => { e.preventDefault(); submit(); }}
    >
      <label htmlFor={id} className="sr-only">Add a stock to your watchlist</label>
      <div className="relative min-w-0 flex-1">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-subtle" aria-hidden />
        <input
          ref={inputRef}
          id={id}
          type="text"
          role="combobox"
          aria-expanded={showList}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={showList && active >= 0 ? `${listId}-${active}` : undefined}
          aria-describedby={hint ? hintId : undefined}
          autoComplete="off"
          spellCheck={false}
          placeholder="Add a stock, e.g. AAPL"
          value={query}
          onChange={(e) => { setQuery(e.target.value); setOpen(true); setActive(-1); setHint(null); }}
          onFocus={() => { clearTimeout(blurTimer.current); setOpen(true); }}
          onBlur={() => { blurTimer.current = setTimeout(() => setOpen(false), 120); }}
          onKeyDown={onKey}
          className={cn(inputClass, "pl-9 pr-8")}
        />
        {status === "loading" && showList && <Loader2 className="absolute right-2.5 top-1/2 size-4 -translate-y-1/2 animate-spin text-subtle" aria-hidden />}
      </div>
      <Button type="submit" variant="primary" aria-label="Add to watchlist"><Plus className="size-4" aria-hidden /><span className="max-sm:sr-only">Add</span></Button>

      {showList && (
        <div className="absolute inset-x-0 top-[calc(100%+6px)] z-40 overflow-hidden rounded-md border border-border bg-surface shadow-card">
          <ul id={listId} role="listbox" aria-label="Matching stocks" className="max-h-72 overflow-y-auto py-1">
            {items.map((s, i) => {
              const added = have.has(s.symbol.toUpperCase());
              return (
                <li
                  key={s.symbol}
                  id={`${listId}-${i}`}
                  role="option"
                  aria-selected={i === active}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => choose(s)}
                  onMouseEnter={() => setActive(i)}
                  className={cn("flex cursor-pointer items-center justify-between gap-3 px-3 py-2 text-sm", i === active && "bg-surface-2")}
                >
                  <span className="min-w-0 truncate">
                    <span className="font-semibold text-text">{s.symbol}</span>{" "}
                    <span className="ml-1 text-muted">{s.name}</span>
                  </span>
                  {added
                    ? <span className="inline-flex shrink-0 items-center gap-1 text-xs text-muted"><Check className="size-3.5" aria-hidden />On your list</span>
                    : <span className="shrink-0 text-xs text-subtle">{s.exchange}</span>}
                </li>
              );
            })}
          </ul>
          {status === "ready" && items.length === 0 && <p className="px-3 py-3 text-sm text-muted">No stock matches “{q.toUpperCase()}”.</p>}
          {status === "error" && <p className="px-3 py-3 text-sm text-muted">Search is unavailable right now. Try again in a moment.</p>}
          {status === "loading" && items.length === 0 && <p className="px-3 py-3 text-sm text-subtle">Searching…</p>}
          {hint && items.length > 0 && <p id={hintId} role="status" className="border-t border-border px-3 py-2 text-xs text-muted">{hint}</p>}
        </div>
      )}
      {hint && !showList && <p id={hintId} role="status" className="absolute left-0 top-[calc(100%+6px)] text-xs text-muted">{hint}</p>}
    </form>
  );
}
