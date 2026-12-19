"use client";
import { useRef } from "react";
import { cn } from "./cn";

export interface SegmentedOption<T extends string> { value: T; label: React.ReactNode; count?: number }
export interface SegmentedControlProps<T extends string> {
  options: SegmentedOption<T>[];
  value: T;
  onChange: (v: T) => void;
  /** Accessible name of the group, e.g. "Sentiment". */
  label: string;
  size?: "sm" | "md";
  className?: string;
}

/** A row of mutually exclusive options (radio group): arrow keys move, one tab stop. */
export function SegmentedControl<T extends string>({ options, value, onChange, label, size = "md", className }: SegmentedControlProps<T>) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const onKey = (e: React.KeyboardEvent, i: number) => {
    const d = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    const n = (i + d + options.length) % options.length;
    onChange(options[n].value);
    refs.current[n]?.focus();
  };
  return (
    <div role="radiogroup" aria-label={label} className={cn("inline-flex rounded-md border border-border bg-surface-2 p-0.5", className)}>
      {options.map((o, i) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            ref={(el) => { refs.current[i] = el; }}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={on ? 0 : -1}
            onClick={() => onChange(o.value)}
            onKeyDown={(e) => onKey(e, i)}
            className={cn(
              "inline-flex items-center gap-1.5 whitespace-nowrap rounded-[calc(var(--r-md)-3px)] font-medium transition-colors",
              size === "sm" ? "h-7 px-2.5 text-xs" : "h-8 px-3 text-sm",
              on ? "bg-surface text-text shadow-card" : "text-muted hover:text-text",
            )}
          >
            {o.label}
            {o.count != null && <span className={cn("num text-xs", on ? "text-muted" : "text-subtle")}>{o.count}</span>}
          </button>
        );
      })}
    </div>
  );
}
