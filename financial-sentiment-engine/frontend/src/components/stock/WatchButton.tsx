"use client";
// Watch / Watching toggle (POST /api/watchlist with an explicit add/remove action). Signed-out visitors go to sign in and come back here.
import { useCallback, useState } from "react";
import { Star } from "lucide-react";
import { Button, ButtonLink, cn, useToast } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type { WatchItem } from "@/lib/types";
import { stockHref } from "@/components/shell";
import { useAsync } from "./useAsync";

export function WatchButton({ symbol, name }: { symbol: string; name: string }) {
  const { status, username } = useAuth();
  const toast = useToast();
  const load = useCallback((signal: AbortSignal) => api.watchlist(signal), []);
  const list = useAsync<WatchItem[]>(status === "signed-in" ? `wl|${username}` : null, load);
  // What the last toggle answered, for this symbol; null until the user toggles.
  const [toggled, setToggled] = useState<{ symbol: string; on: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  if (status !== "signed-in") {
    return (
      <ButtonLink variant="secondary" href={`/login?next=${encodeURIComponent(stockHref(symbol))}`} aria-disabled={status === "loading" || undefined}>
        <Star className="size-4" aria-hidden />Watch
      </ButtonLink>
    );
  }

  const on = toggled?.symbol === symbol ? toggled.on : !!list.data?.some((w) => w.ticker.toUpperCase() === symbol);
  // `want`: true adds, false removes (explicit, so a double click or a retried request can't flip it back).
  const toggle = async (want: boolean, undo = false) => {
    setBusy(true);
    try {
      const res = await api.toggleWatchlist(symbol, name, want ? "add" : "remove");
      const added = res.status === "added";
      setToggled({ symbol, on: added });
      if (!undo) {
        toast({
          tone: "success",
          title: added ? `Added ${symbol} to your watchlist` : `Removed ${symbol} from your watchlist`,
          action: { label: "Undo", onClick: () => void toggle(!added, true) },
        });
      }
    } catch (e) {
      toast({ tone: "error", title: "Couldn't update your watchlist", description: e instanceof ApiError ? e.message : undefined });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Button variant="secondary" onClick={() => toggle(!on)} loading={busy} disabled={list.loading && !list.data} aria-pressed={on}
      className={cn(on && "border-border-strong")}>
      {!busy && <Star className={cn("size-4 transition-transform", on && "scale-110 fill-current")} aria-hidden />}
      {on ? "Watching" : "Watch"}
    </Button>
  );
}
