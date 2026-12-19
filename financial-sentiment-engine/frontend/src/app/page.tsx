import type { Metadata } from "next";
import { DashboardPlaceholder } from "./DashboardPlaceholder";

// Same segment as the root layout, so its title template does not apply here: give the full title.
export const metadata: Metadata = { title: { absolute: "Dashboard · Financial Sentiment Engine" } };

export default function DashboardPage() {
  return <DashboardPlaceholder />;
}
