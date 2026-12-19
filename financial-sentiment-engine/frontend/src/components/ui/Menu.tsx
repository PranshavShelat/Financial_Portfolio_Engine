"use client";
import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import { cn } from "./cn";

export type MenuItem =
  | { kind?: "item"; label: string; icon?: React.ReactNode; onSelect: () => void; danger?: boolean }
  | { kind: "link"; label: string; icon?: React.ReactNode; href: string }
  | { kind: "label"; label: string };

export interface MenuProps {
  /** Renders the trigger; spread the props onto a <button>. */
  trigger: (props: { ref: React.Ref<HTMLButtonElement>; "aria-haspopup": "menu"; "aria-expanded": boolean; "aria-controls": string; onClick: () => void; onKeyDown: (e: React.KeyboardEvent) => void }) => React.ReactNode;
  items: MenuItem[];
  align?: "start" | "end";
  className?: string;
}

/** Dropdown menu with menu-button keyboard behaviour: arrows, Home/End, Esc, Tab closes. */
export function Menu({ trigger, items, align = "end", className }: MenuProps) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const btn = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const focusables = () => Array.from(list.current?.querySelectorAll<HTMLElement>("[role=menuitem]") ?? []);
  const focusAt = (i: number) => { const f = focusables(); f[(i + f.length) % f.length]?.focus(); };

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (!list.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    // Focus the first item once the list is in the DOM.
    requestAnimationFrame(() => list.current?.querySelector<HTMLElement>("[role=menuitem]")?.focus());
    return () => document.removeEventListener("mousedown", onDoc);
  }, [open]);

  const close = (refocus = true) => { setOpen(false); if (refocus) btn.current?.focus(); };
  const onListKey = (e: React.KeyboardEvent) => {
    const f = focusables();
    const i = f.indexOf(document.activeElement as HTMLElement);
    if (e.key === "ArrowDown") { e.preventDefault(); focusAt(i + 1); }
    else if (e.key === "ArrowUp") { e.preventDefault(); focusAt(i - 1); }
    else if (e.key === "Home") { e.preventDefault(); focusAt(0); }
    else if (e.key === "End") { e.preventDefault(); focusAt(-1); }
    else if (e.key === "Escape") { e.preventDefault(); close(); }
    else if (e.key === "Tab") close(false);
  };

  return (
    <div className={cn("relative", className)}>
      {trigger({
        ref: btn, "aria-haspopup": "menu", "aria-expanded": open, "aria-controls": id,
        onClick: () => setOpen((o) => !o),
        onKeyDown: (e) => { if (e.key === "ArrowDown") { e.preventDefault(); setOpen(true); } },
      })}
      {open && (
        <div
          ref={list}
          id={id}
          role="menu"
          onKeyDown={onListKey}
          className={cn("absolute top-[calc(100%+6px)] z-50 min-w-52 rounded-md border border-border bg-surface p-1 shadow-card", align === "end" ? "right-0" : "left-0")}
        >
          {items.map((it, i) => {
            const cls = "flex w-full items-center gap-2 rounded-sm px-2.5 py-2 text-left text-sm text-text hover:bg-surface-2 focus-visible:bg-surface-2 focus-visible:outline-none [&_svg]:size-4 [&_svg]:text-muted";
            if (it.kind === "label") return <div key={i} className="px-2.5 pb-1.5 pt-1 text-xs text-subtle" role="none">{it.label}</div>;
            if (it.kind === "link") return <Link key={i} role="menuitem" tabIndex={-1} href={it.href} className={cls} onClick={() => close(false)}>{it.icon}{it.label}</Link>;
            return (
              <button key={i} type="button" role="menuitem" tabIndex={-1} className={cn(cls, it.danger && "text-loss [&_svg]:text-loss")} onClick={() => { close(); it.onSelect(); }}>
                {it.icon}{it.label}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
