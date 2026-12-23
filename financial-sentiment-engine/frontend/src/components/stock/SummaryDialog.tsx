"use client";
// Article summary: POST /api/summarize reads the linked page and asks Llama 3 for 3–4 sentences.
import { useCallback } from "react";
import { ExternalLink } from "lucide-react";
import { Button, Dialog, ErrorState, LoadingText, Skeleton } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import type { Headline } from "./headlines";
import { useAsync } from "./useAsync";

export function SummaryDialog({ headline, onClose }: { headline: Headline | null; onClose: () => void }) {
  const url = headline?.url ?? null;
  const load = useCallback(async (signal: AbortSignal) => (await api.summarize(url!, signal)).summary?.trim() ?? "", [url]);
  const res = useAsync<string>(url ? `sum|${url}` : null, load);

  return (
    <Dialog
      open={!!headline}
      onClose={onClose}
      size="lg"
      sheetOnMobile
      title={headline?.headline ?? "Article summary"}
      description={headline?.provider ? `Summary of the ${headline.provider} article, written by Llama 3` : "Summary of the article, written by Llama 3"}
      footer={headline?.url && (
        <>
          <Button variant="secondary" onClick={onClose}>Close</Button>
          <a href={headline.url} target="_blank" rel="noopener noreferrer"
            className="inline-flex h-10 items-center gap-2 rounded-md bg-accent px-4 text-sm font-medium text-accent-fg hover:brightness-110">
            Read the article<ExternalLink className="size-4" aria-hidden /><span className="sr-only"> (opens in a new tab)</span>
          </a>
        </>
      )}
    >
      {res.loading && !res.error ? (
        <div>
          <LoadingText>Summarizing the article</LoadingText>
          <p className="mb-3 text-sm text-muted">Reading the article and summarizing it. This can take a few seconds.</p>
          <div className="flex flex-col gap-2" aria-hidden>
            <Skeleton className="h-4 w-full" /><Skeleton className="h-4 w-11/12" /><Skeleton className="h-4 w-4/5" /><Skeleton className="h-4 w-2/3" />
          </div>
        </div>
      ) : res.error ? (
        <ErrorState
          variant="inline"
          title="Couldn't summarize this article."
          description={res.error instanceof ApiError && (res.error.kind === "network" || res.error.kind === "http") && res.error.message ? res.error.message : "The page may be behind a paywall, or the model is offline."}
          onRetry={res.reload}
          retrying={res.loading}
        />
      ) : (
        <p className="text-[15px] leading-relaxed text-text">{res.data || "The model returned an empty summary."}</p>
      )}
    </Dialog>
  );
}
