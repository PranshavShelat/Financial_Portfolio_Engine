import type { Metadata } from "next";
import { Compass } from "lucide-react";
import { ButtonLink, EmptyState, Panel } from "@/components/ui";

export const metadata: Metadata = { title: "Page not found" };

/** Any URL that matches no page (inside the app shell, so the top bar and search still work). */
export default function NotFound() {
  return (
    <Panel className="mx-auto max-w-xl">
      <h1 className="sr-only">Page not found</h1>
      <EmptyState
        icon={<Compass />}
        title="This page doesn’t exist"
        description="The address may be mistyped, or the page has moved. To look up a stock, use Search stocks."
        action={<ButtonLink variant="secondary" href="/">Back to dashboard</ButtonLink>}
      />
    </Panel>
  );
}
