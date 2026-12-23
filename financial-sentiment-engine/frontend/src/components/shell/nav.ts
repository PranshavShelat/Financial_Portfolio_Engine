import { LayoutDashboard, Star, Wallet } from "lucide-react";

export const NAV = [
  { href: "/", label: "Dashboard", icon: LayoutDashboard },
  { href: "/watchlist", label: "Watchlist", icon: Star },
  { href: "/portfolio", label: "Portfolio", icon: Wallet },
] as const;

export const isActive = (pathname: string, href: string) => (href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(href + "/"));

export const stockHref = (symbol: string) => `/stock/${encodeURIComponent(symbol.trim().toUpperCase())}`;
/** A symbol for titles and headings: a pasted URL can carry hundreds of characters. */
export const shortSymbol = (symbol: string, max = 24) => (symbol.length > max ? `${symbol.slice(0, max - 1)}…` : symbol);
