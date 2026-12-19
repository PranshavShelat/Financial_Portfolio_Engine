import type { Metadata } from "next";
import { StockPlaceholder } from "./StockPlaceholder";

type Props = { params: Promise<{ symbol: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { symbol } = await params;
  return { title: decodeURIComponent(symbol).toUpperCase() };
}

export default async function StockPage({ params }: Props) {
  const { symbol } = await params;
  return <StockPlaceholder symbol={decodeURIComponent(symbol).toUpperCase()} />;
}
