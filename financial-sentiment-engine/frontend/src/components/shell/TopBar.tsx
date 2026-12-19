"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Search } from "lucide-react";
import { IconButton, cn } from "@/components/ui";
import { AccountMenu } from "./AccountMenu";
import { StockSearch } from "./StockSearch";
import { ThemeToggle } from "./ThemeToggle";
import { Wordmark } from "./Wordmark";
import { NAV, isActive } from "./nav";

export function TopBar({ onOpenCommand }: { onOpenCommand: () => void }) {
  const pathname = usePathname() || "/";
  return (
    <header className="sticky top-0 z-40 border-b border-border bg-bg">
      <div className="mx-auto flex h-[var(--topbar-h)] max-w-7xl items-center gap-3 px-4 sm:px-6">
        <Wordmark />
        <nav aria-label="Main" className="ml-4 hidden items-center gap-1 md:flex">
          {NAV.map((n) => {
            const on = isActive(pathname, n.href);
            return (
              <Link
                key={n.href}
                href={n.href}
                aria-current={on ? "page" : undefined}
                className={cn("relative rounded-md px-3 py-2 text-sm font-medium transition-colors", on ? "text-text" : "text-muted hover:text-text")}
              >
                {n.label}
                {on && <span className="absolute inset-x-3 -bottom-[11px] h-0.5 rounded-full bg-accent" aria-hidden />}
              </Link>
            );
          })}
        </nav>
        <div className="ml-auto flex items-center gap-1.5">
          <StockSearch className="hidden w-64 lg:block xl:w-80" onOpenCommand={onOpenCommand} />
          <IconButton label="Search stocks" className="lg:hidden" onClick={onOpenCommand}><Search className="size-[18px]" aria-hidden /></IconButton>
          <ThemeToggle />
          <AccountMenu />
        </div>
      </div>
    </header>
  );
}
