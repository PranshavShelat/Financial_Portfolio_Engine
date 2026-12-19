"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Search } from "lucide-react";
import { cn } from "@/components/ui";
import { NAV, isActive } from "./nav";

/** Bottom navigation on phones. */
export function MobileTabBar({ onSearch }: { onSearch: () => void }) {
  const pathname = usePathname() || "/";
  const item = "flex flex-1 flex-col items-center justify-center gap-0.5 text-[11px] font-medium";
  return (
    <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-surface pb-[env(safe-area-inset-bottom)] md:hidden">
      <div className="flex h-[var(--tabbar-h)]">
        {NAV.map((n) => {
          const on = isActive(pathname, n.href);
          return (
            <Link key={n.href} href={n.href} aria-current={on ? "page" : undefined} className={cn(item, on ? "text-accent" : "text-muted")}>
              <n.icon className="size-5" aria-hidden />
              {n.label}
            </Link>
          );
        })}
        <button type="button" onClick={onSearch} className={cn(item, "text-muted")}>
          <Search className="size-5" aria-hidden />
          Search
        </button>
      </div>
    </nav>
  );
}
