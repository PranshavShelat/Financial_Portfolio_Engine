import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { shortSymbol } from "@/components/shell/nav";
import { StockScreen } from "@/components/stock/StockScreen";

type Props = { params: Promise<{ symbol: string }> };

const clean = (raw: string) => {
  try { return decodeURIComponent(raw).trim().toUpperCase(); } catch { return raw.trim().toUpperCase(); }
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { symbol } = await params;
  return { title: shortSymbol(clean(symbol)) };
}

export default async function StockPage({ params }: Props) {
  const { symbol } = await params;
  const s = clean(symbol);
  if (!s) notFound(); // "/stock/%20": no symbol to look up
  // key: a new symbol starts with fresh state (period, dialogs, questions).
  return <StockScreen key={s} symbol={s} />;
}
