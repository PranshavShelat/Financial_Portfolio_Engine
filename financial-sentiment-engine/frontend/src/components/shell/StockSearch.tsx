"use client";
import { useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Search } from "lucide-react";
import { cn, inputClass } from "@/components/ui";
import { stockHref } from "./nav";
import { useSuggestions } from "./useSuggestions";

/**
 * Stock search in the top bar (WAI-ARIA combobox with a listbox popup). Typing shows suggestions; arrows move,
 * Enter opens the highlighted stock (or the typed symbol), Esc closes. The list closes after a choice.
 */
export function StockSearch({ className, onOpenCommand }: { className?: string; onOpenCommand?: () => void }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const input = useRef<HTMLInputElement>(null);
  const blurTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const reopen = () => { clearTimeout(blurTimer.current); setOpen(true); };
  const listId = useId();
  const { items, status } = useSuggestions(open ? query : "");
  const showList = open && query.trim().length > 0;

  const go = (symbol: string) => {
    setOpen(false);
    setQuery("");
    setActive(-1);
    input.current?.blur();
    router.push(stockHref(symbol));
  };

  const onKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") { e.preventDefault(); reopen(); setActive((a) => Math.min(items.length - 1, a + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(-1, a - 1)); }
    else if (e.key === "Enter") {
      e.preventDefault();
      if (active >= 0 && items[active]) go(items[active].symbol);
      else if (query.trim()) go(query);
    } else if (e.key === "Escape") { if (open) { e.preventDefault(); setOpen(false); setActive(-1); } else setQuery(""); }
  };

  return (
    <div className={cn("relative", className)}>
      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-subtle" aria-hidden />
      <input
        ref={input}
        type="text"
        role="combobox"
        aria-label="Search stocks"
        aria-expanded={showList}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={showList && active >= 0 ? `${listId}-${active}` : undefined}
        autoComplete="off"
        spellCheck={false}
        placeholder="Search stocks"
        value={query}
        onChange={(e) => { setQuery(e.target.value); reopen(); setActive(-1); }}
        // Closing waits a moment so a click on an option still lands; refocusing cancels a pending close.
        onFocus={reopen}
        onBlur={() => { blurTimer.current = setTimeout(() => setOpen(false), 120); }}
        onKeyDown={onKey}
        className={cn(inputClass, "h-9 pl-9 pr-14")}
      />
      <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2">
        {status === "loading" && showList ? <Loader2 className="size-4 animate-spin text-subtle" aria-hidden /> : (
          <kbd className="hidden rounded-sm border border-border px-1.5 py-0.5 font-sans text-[11px] text-subtle sm:inline">⌘K</kbd>
        )}
      </span>
      {onOpenCommand && <span className="sr-only">Press Control K or Command K to open the command menu.</span>}
      {showList && (
        <div className="absolute inset-x-0 top-[calc(100%+6px)] z-50 overflow-hidden rounded-md border border-border bg-surface shadow-card">
          <ul id={listId} role="listbox" aria-label="Matching stocks" className="max-h-80 overflow-y-auto py-1">
            {items.map((s, i) => (
              <li
                key={s.symbol}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={i === active}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => go(s.symbol)}
                onMouseEnter={() => setActive(i)}
                className={cn("flex cursor-pointer items-center justify-between gap-3 px-3 py-2 text-sm", i === active && "bg-surface-2")}
              >
                <span className="min-w-0">
                  <span className="font-semibold text-text">{s.symbol}</span>
                  <span className="ml-2 truncate text-muted">{s.name}</span>
                </span>
                <span className="shrink-0 text-xs text-subtle">{s.exchange}</span>
              </li>
            ))}
          </ul>
          {status === "ready" && items.length === 0 && <p className="px-3 py-3 text-sm text-muted">No matches. Press Enter to open “{query.trim().toUpperCase()}”.</p>}
          {status === "error" && <p className="px-3 py-3 text-sm text-muted" role="alert">Search is unavailable right now. Press Enter to open “{query.trim().toUpperCase()}”.</p>}
          {status === "loading" && items.length === 0 && <p className="px-3 py-3 text-sm text-subtle">Searching…</p>}
        </div>
      )}
    </div>
  );
}
