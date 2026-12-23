import type { Metadata } from "next";
import { Dashboard } from "@/components/dashboard/Dashboard";

// Same segment as the root layout, so its title template does not apply here: give the full title.
export const metadata: Metadata = { title: { absolute: "Dashboard · LLM-Powered Stock Insights" } };

export default function DashboardPage() {
  return <Dashboard />;
}
