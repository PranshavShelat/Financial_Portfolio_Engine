import type { Metadata } from "next";
import { WatchlistScreen } from "@/components/watchlist/WatchlistScreen";

export const metadata: Metadata = { title: "Watchlist" };

export default function WatchlistPage() {
  return <WatchlistScreen />;
}
