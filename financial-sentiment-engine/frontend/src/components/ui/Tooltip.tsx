"use client";
import { useId, useState } from "react";
import { cn } from "./cn";

/**
 * Short help text on hover and keyboard focus. The trigger must be focusable (a button or link);
 * the text is linked with aria-describedby. Esc hides it.
 */
export function Tooltip({ content, children, side = "top", className }: { content: React.ReactNode; children: React.ReactElement<React.HTMLAttributes<HTMLElement>>; side?: "top" | "bottom"; className?: string }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <span
      className={cn("relative inline-flex", className)}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onFocus={() => setOpen(true)}
      onBlur={() => setOpen(false)}
      onKeyDown={(e) => { if (e.key === "Escape") setOpen(false); }}
      aria-describedby={id}
    >
      {children}
      <span
        id={id}
        role="tooltip"
        className={cn(
          "pointer-events-none absolute left-1/2 z-50 w-max max-w-64 -translate-x-1/2 rounded-sm border border-border bg-surface px-2 py-1 text-xs text-text shadow-card transition-opacity",
          side === "top" ? "bottom-[calc(100%+6px)]" : "top-[calc(100%+6px)]",
          open ? "opacity-100" : "opacity-0",
        )}
      >
        {content}
      </span>
    </span>
  );
}
