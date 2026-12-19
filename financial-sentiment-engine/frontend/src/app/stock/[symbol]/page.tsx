import type { Metadata } from "next";
import { StockScreen } from "@/components/stock/StockScreen";

type Props = { params: Promise<{ symbol: string }> };

const clean = (raw: string) => {
  try { return decodeURIComponent(raw).trim().toUpperCase(); } catch { return raw.trim().toUpperCase(); }
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { symbol } = await params;
  return { title: clean(symbol) };
}

export default async function StockPage({ params }: Props) {
  const { symbol } = await params;
  const s = clean(symbol);
  // key: a new symbol starts with fresh state (period, dialogs, questions).
  return <StockScreen key={s} symbol={s} />;
}
