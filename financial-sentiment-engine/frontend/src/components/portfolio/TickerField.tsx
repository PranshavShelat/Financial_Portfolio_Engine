"use client";
import { forwardRef, useId, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { cn, inputClass } from "@/components/ui";
import { useSuggestions } from "@/components/shell";
import type { Suggestion } from "@/lib/types";

/**
 * Ticker input with suggestions from /api/suggestions (combobox + listbox). Arrows move, Enter picks, Esc closes the
 * list without closing the dialog. Typing a symbol that isn't suggested is allowed: the price check validates it.
 */
export const TickerField = forwardRef<HTMLInputElement, {
  value: string; onChange: (v: string) => void; onPick: (s: Suggestion) => void; error?: string | null; picked?: Suggestion | null; disabled?: boolean;
}>(function TickerField({ value, onChange, onPick, error, picked, disabled }, ref) {
  const id = useId();
  const listId = `${id}-list`;
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const blur = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const { items, status } = useSuggestions(open ? value : "");
  const show = open && value.trim().length > 0 && (items.length > 0 || status === "error");

  const pick = (s: Suggestion) => { onPick(s); setOpen(false); setActive(-1); };
  const onKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setOpen(true); setActive((a) => Math.min(items.length - 1, a + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(-1, a - 1)); }
    else if (e.key === "Enter" && show && active >= 0 && items[active]) { e.preventDefault(); pick(items[active]); }
    // Keep Esc from closing the whole dialog while the list is open.
    else if (e.key === "Escape" && show) { e.preventDefault(); e.stopPropagation(); setOpen(false); setActive(-1); }
  };
  const describedBy = [error ? `${id}-err` : null, !error && picked ? `${id}-picked` : null].filter(Boolean).join(" ") || undefined;

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium text-text">Ticker symbol</label>
      <div className="relative">
        <input
          ref={ref} id={id} type="text" role="combobox" autoComplete="off" spellCheck={false} autoCapitalize="characters"
          aria-expanded={show} aria-controls={listId} aria-autocomplete="list"
          aria-activedescendant={show && active >= 0 ? `${listId}-${active}` : undefined}
          aria-invalid={error ? true : undefined} aria-describedby={describedBy}
          placeholder="AAPL or RELIANCE.NS" value={value} disabled={disabled}
          onChange={(e) => { onChange(e.target.value); setOpen(true); setActive(-1); }}
          onFocus={() => clearTimeout(blur.current)}
          onBlur={() => { blur.current = setTimeout(() => setOpen(false), 120); }}
          onKeyDown={onKey}
          className={cn(inputClass, "pr-9 uppercase placeholder:normal-case")}
        />
        {status === "loading" && open && value.trim() && <Loader2 className="absolute right-3 top-1/2 size-4 -translate-y-1/2 animate-spin text-subtle" aria-hidden />}
        {show && (
          <div className="absolute inset-x-0 top-[calc(100%+4px)] z-10 overflow-hidden rounded-md border border-border bg-surface shadow-card">
            {status === "error" && !items.length ? (
              <p className="px-3 py-2.5 text-sm text-muted" role="alert">Suggestions aren&apos;t available right now. You can still type the full symbol.</p>
            ) : (
              <ul id={listId} role="listbox" aria-label="Matching stocks" className="max-h-60 overflow-y-auto py-1">
                {items.map((s, i) => (
                  <li
                    key={s.symbol} id={`${listId}-${i}`} role="option" aria-selected={i === active}
                    onMouseDown={(e) => e.preventDefault()} onClick={() => pick(s)} onMouseEnter={() => setActive(i)}
                    className={cn("flex cursor-pointer items-center justify-between gap-3 px-3 py-2 text-sm", i === active && "bg-surface-2")}
                  >
                    <span className="min-w-0 truncate"><span className="font-semibold text-text">{s.symbol}</span><span className="ml-2 text-muted">{s.name}</span></span>
                    <span className="shrink-0 text-xs text-subtle">{s.exchange}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
      {error ? <p id={`${id}-err`} className="text-xs font-medium text-loss">{error}</p>
        : picked ? <p id={`${id}-picked`} className="truncate text-xs text-subtle">{picked.name} · {picked.exchange}</p> : null}
    </div>
  );
});
