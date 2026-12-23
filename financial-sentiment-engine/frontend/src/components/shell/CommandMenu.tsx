"use client";
import { useId, useMemo, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { CornerDownLeft, LogIn, LogOut, Moon, Search, Sun, TrendingUp } from "lucide-react";
import { Dialog, cn } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { toggleTheme, useTheme } from "@/lib/theme";
import { useToast } from "@/components/ui";
import { NAV, stockHref } from "./nav";
import { useSuggestions } from "./useSuggestions";

interface Cmd { id: string; group: string; label: string; hint?: string; icon: React.ReactNode; run: () => void }

/** ⌘K / Ctrl+K: search stocks, jump to a page, switch theme, sign in or out. Also the phone search sheet. */
export function CommandMenu({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onClose={onClose} title="Search and commands" hideTitle sheetOnMobile size="lg" className="sm:mt-[12vh] sm:mb-auto">
      {open && <CommandBody onClose={onClose} />}
    </Dialog>
  );
}

function CommandBody({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const pathname = usePathname();
  const theme = useTheme();
  const { status, signOut } = useAuth();
  const toast = useToast();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const listId = useId();
  const input = useRef<HTMLInputElement>(null);
  const { items: stocks, status: sStatus } = useSuggestions(query);

  const go = (href: string) => { onClose(); router.push(href); };
  const q = query.trim().toLowerCase();

  const cmds = useMemo<Cmd[]>(() => {
    const list: Cmd[] = [];
    for (const n of NAV) if (!q || n.label.toLowerCase().includes(q))
      list.push({ id: `p-${n.href}`, group: "Pages", label: n.label, hint: pathname === n.href ? "Current page" : undefined, icon: <n.icon aria-hidden />, run: () => go(n.href) });
    const actions: Cmd[] = [
      { id: "a-theme", group: "Actions", label: `Switch to ${theme === "dark" ? "light" : "dark"} theme`, icon: theme === "dark" ? <Sun aria-hidden /> : <Moon aria-hidden />, run: () => { toggleTheme(); onClose(); } },
      status === "signed-in"
        ? { id: "a-out", group: "Actions", label: "Sign out", icon: <LogOut aria-hidden />, run: () => { signOut(); onClose(); toast({ title: "Signed out", tone: "info" }); router.push("/"); } }
        : { id: "a-in", group: "Actions", label: "Sign in", icon: <LogIn aria-hidden />, run: () => go(`/login?next=${encodeURIComponent(pathname || "/")}`) },
    ];
    for (const a of actions) if (!q || a.label.toLowerCase().includes(q) || (q.length >= 3 && a.id === "a-theme" && "theme dark light".includes(q))) list.push(a);
    // With a query, matching pages/actions come first (typing "watch" opens the Watchlist), then stocks.
    if (!q) return list;
    for (const s of stocks) list.push({ id: `s-${s.symbol}`, group: "Stocks", label: `${s.symbol}`, hint: `${s.name} · ${s.exchange}`, icon: <TrendingUp aria-hidden />, run: () => go(stockHref(s.symbol)) });
    // A typed symbol only when search has nothing to offer: with suggestions showing, the text is likely a company
    // name ("tesla"), and opening it as a symbol leads nowhere.
    if (/^[a-z0-9.^=-]{1,15}$/i.test(query.trim()) && (sStatus === "error" || (sStatus === "ready" && stocks.length === 0)))
      list.push({ id: "s-typed", group: "Stocks", label: `Open “${query.trim().toUpperCase()}” as a symbol`, hint: sStatus === "error" ? "Search is unavailable" : "No matching stocks", icon: <Search aria-hidden />, run: () => go(stockHref(query)) });
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stocks, sStatus, q, query, pathname, theme, status]);

  const sel = Math.min(active, cmds.length - 1);
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(cmds.length - 1, a + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
    else if (e.key === "Enter") { e.preventDefault(); cmds[sel]?.run(); }
  };

  let lastGroup = "";
  return (
    <div className="-mx-5 -my-4">
      <div className="flex items-center gap-2 border-b border-border px-4">
        <Search className="size-4 shrink-0 text-subtle" aria-hidden />
        <input
          ref={input}
          autoFocus
          role="combobox"
          aria-expanded="true"
          aria-controls={listId}
          aria-activedescendant={cmds[sel] ? `${listId}-${cmds[sel].id}` : undefined}
          aria-label="Search stocks, pages and commands"
          placeholder="Search stocks, pages and commands…"
          autoComplete="off"
          spellCheck={false}
          value={query}
          onChange={(e) => { setQuery(e.target.value); setActive(0); }}
          onKeyDown={onKey}
          className="h-12 min-w-0 flex-1 bg-transparent text-[15px] text-text placeholder:text-subtle focus-visible:outline-none"
        />
        <kbd className="hidden rounded-sm border border-border px-1.5 py-0.5 text-[11px] text-subtle sm:inline">Esc</kbd>
      </div>
      <ul id={listId} role="listbox" aria-label="Results" className="max-h-[min(60dvh,26rem)] overflow-y-auto p-2">
        {cmds.map((c, i) => {
          const header = c.group !== lastGroup ? c.group : null;
          lastGroup = c.group;
          return (
            <li key={c.id} role="presentation">
              {header && <div className="px-2 pb-1 pt-2 text-xs font-medium text-subtle" aria-hidden>{header}</div>}
              <div
                id={`${listId}-${c.id}`}
                role="option"
                aria-selected={i === sel}
                onMouseMove={() => setActive(i)}
                onClick={c.run}
                className={cn("flex cursor-pointer items-center gap-3 rounded-sm px-2 py-2 text-sm [&_svg]:size-4 [&_svg]:text-muted", i === sel && "bg-surface-2")}
              >
                {c.icon}
                <span className="font-medium text-text">{c.label}</span>
                {c.hint && <span className="min-w-0 truncate text-muted">{c.hint}</span>}
                {i === sel && <CornerDownLeft className="ml-auto shrink-0" aria-hidden />}
              </div>
            </li>
          );
        })}
        {q && sStatus === "loading" && stocks.length === 0 && <li className="px-2 py-2 text-sm text-subtle" role="presentation">Searching stocks…</li>}
        {q && sStatus === "error" && <li className="px-2 py-2 text-sm text-muted" role="presentation">Stock search is unavailable right now.</li>}
      </ul>
    </div>
  );
}
