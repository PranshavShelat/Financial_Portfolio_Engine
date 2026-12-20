"use client";
// Document Q&A (RAG): add filings or a PDF to the vector store, then ask questions answered by Gemini with the
// passages it used. POST /api/rag/query; ingestion in useIngest.ts. Every document route needs a signed-in user.
import { useId, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { AlertTriangle, CheckCircle2, FileUp, Library, LogIn, Search } from "lucide-react";
import { Button, ButtonLink, Input, LoadingText, Skeleton } from "@/components/ui";
import { stockHref } from "@/components/shell";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type { RagAnswer } from "@/lib/types";
import { INGEST_STEPS, ingestSource, useAutoIngest, useUpload, type IngestState } from "./useIngest";
import { Tile } from "./Tile";

const NO_DOCS = /no documents have been ingested/i;
const SUGGESTED = ["What are the main risks?", "How did revenue change?", "What does management expect next?"];

type Ask =
  | { phase: "idle" }
  | { phase: "asking"; question: string }
  | { phase: "answered"; question: string; answer: RagAnswer }
  | { phase: "error"; question: string; message: string; detail?: string };

export function DocumentsTile({ symbol, className }: { symbol: string; className?: string }) {
  const { status } = useAuth();
  const auto = useAutoIngest(symbol);
  const upload = useUpload(symbol);
  const fileRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [ask, setAsk] = useState<Ask>({ phase: "idle" });
  const [forSymbol, setForSymbol] = useState(symbol);
  if (forSymbol !== symbol) { setForSymbol(symbol); setAsk({ phase: "idle" }); setQuery(""); }
  const inputId = useId();
  const source = ingestSource(symbol);

  if (status !== "signed-in") {
    return (
      <Tile title="Ask the documents" note="Answers from Gemini, using filings and PDFs added to the document store" className={className}>
        <div className="flex flex-col items-start gap-3 rounded-md border border-dashed border-border p-4 text-sm">
          <div>
            <p className="font-medium text-text">Sign in to use document Q&amp;A</p>
            <p className="mt-0.5 text-muted">Importing filings, uploading PDFs and asking questions need an account.</p>
          </div>
          <ButtonLink size="sm" variant="secondary" href={`/login?next=${encodeURIComponent(stockHref(symbol))}`} aria-disabled={status === "loading" || undefined}>
            <LogIn className="size-4" aria-hidden />Sign in
          </ButtonLink>
        </div>
      </Tile>
    );
  }

  const run = async (q: string) => {
    const question = q.trim();
    if (!question || ask.phase === "asking") return;
    setAsk({ phase: "asking", question });
    try {
      const answer = await api.ragQuery(question, symbol);
      setAsk({ phase: "answered", question, answer: { answer: answer?.answer ?? "", citations: Array.isArray(answer?.citations) ? answer.citations : [] } });
    } catch (e) {
      const http = e instanceof ApiError && e.kind === "http";
      // 503 carries a message meant for people (e.g. the Gemini key is missing); other errors keep a generic line.
      const plain = http && (e as ApiError).status === 503;
      setAsk({
        phase: "error", question,
        message: plain ? (e as ApiError).message : http ? "The document service couldn't answer. Try again in a moment." : e instanceof ApiError ? e.message : "Something went wrong.",
        detail: http && !plain ? (e as ApiError).message : undefined,
      });
    }
  };

  return (
    <Tile title="Ask the documents" note="Answers from Gemini, using filings and PDFs added to the document store" className={className}>
      <div className="flex flex-col gap-5">
        <section aria-label="Add documents" className="grid gap-3 sm:grid-cols-2">
          <IngestCard
            icon={<Library />}
            title={source === "us" ? "Latest SEC filing" : "Recent news articles"}
            text={source === "us" ? `Fetch ${symbol}'s latest 10-K or 10-Q from SEC EDGAR.` : `Fetch the latest Yahoo Finance articles about ${symbol}.`}
            state={auto.state}
            action={<Button variant="secondary" size="sm" onClick={auto.start} loading={auto.state.phase === "running"}>{auto.state.phase === "done" ? "Import again" : "Import"}</Button>}
          />
          <IngestCard
            icon={<FileUp />}
            title="Your own PDF"
            text="An earnings report, transcript or research note."
            state={upload.state}
            action={
              <>
                <input ref={fileRef} type="file" accept="application/pdf,.pdf" className="sr-only" tabIndex={-1} aria-hidden
                  onChange={(e) => { const f = e.target.files?.[0]; if (f) upload.upload(f); e.target.value = ""; }} />
                <Button variant="secondary" size="sm" onClick={() => fileRef.current?.click()} loading={upload.state.phase === "running"}>Choose PDF</Button>
              </>
            }
          />
        </section>

        <form onSubmit={(e) => { e.preventDefault(); run(query); }} className="flex flex-col gap-2" aria-busy={ask.phase === "asking"}>
          <label htmlFor={inputId} className="text-sm font-medium text-text">Question</label>
          <div className="flex gap-2">
            <Input id={inputId} value={query} onChange={(e) => setQuery(e.target.value)} placeholder={`e.g. What does ${symbol} say about demand?`} className="min-w-0 flex-1" />
            <Button type="submit" loading={ask.phase === "asking"} disabled={!query.trim()}>
              {ask.phase !== "asking" && <Search className="size-4" aria-hidden />}Ask
            </Button>
          </div>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Suggested questions">
            {SUGGESTED.map((q) => (
              <button key={q} type="button" disabled={ask.phase === "asking"} onClick={() => { setQuery(q); run(q); }}
                className="rounded-full border border-border px-2.5 py-1 text-xs text-muted transition-colors hover:border-border-strong hover:bg-surface-2 hover:text-text active:scale-[0.98] disabled:opacity-50">
                {q}
              </button>
            ))}
          </div>
        </form>

        <AnswerView ask={ask} onRetry={() => ask.phase === "error" && run(ask.question)} />
      </div>
    </Tile>
  );
}

function IngestCard({ icon, title, text, state, action }: { icon: React.ReactNode; title: string; text: string; state: IngestState; action: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-3 rounded-md border border-border bg-surface-2/40 p-3">
      <div className="flex items-start gap-3">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-md border border-border bg-surface text-muted [&_svg]:size-4" aria-hidden>{icon}</span>
        <div className="min-w-0">
          <p className="text-sm font-medium text-text">{title}</p>
          <p className="text-xs text-muted">{text}</p>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">{action}</div>
      <IngestStatus state={state} />
    </div>
  );
}

function IngestStatus({ state }: { state: IngestState }) {
  return (
    <div aria-live="polite" className="empty:hidden">
      {state.phase === "running" && (
        <div className="flex flex-col gap-1.5">
          <div className="h-1 w-full overflow-hidden rounded-full bg-surface-2" role="progressbar" aria-label="Import progress"
            aria-valuemin={0} aria-valuemax={INGEST_STEPS} aria-valuenow={state.step} aria-valuetext={state.message}>
            <div className="h-full rounded-full bg-accent transition-[width] duration-300" style={{ width: `${Math.max(6, (state.step / INGEST_STEPS) * 100)}%` }} />
          </div>
          <p className="truncate text-xs text-muted" title={state.message}>{state.message}</p>
        </div>
      )}
      {state.phase === "done" && (
        <p className="flex items-start gap-1.5 text-xs text-text"><CheckCircle2 className="mt-px size-3.5 shrink-0 text-accent" aria-hidden />{state.message}</p>
      )}
      {state.phase === "error" && (
        <div className="flex items-start gap-1.5 text-xs" role="alert">
          <AlertTriangle className="mt-px size-3.5 shrink-0 text-loss" aria-hidden />
          <div className="min-w-0">
            <p className="text-text">{state.message}</p>
            {state.detail && <p className="mt-0.5 break-words font-mono text-2xs text-subtle">{state.detail}</p>}
          </div>
        </div>
      )}
    </div>
  );
}

function AnswerView({ ask, onRetry }: { ask: Ask; onRetry: () => void }) {
  const reduce = useReducedMotion();
  const key = ask.phase === "idle" ? "idle" : `${ask.phase}|${ask.question}`;
  return (
    <div aria-live="polite">
      <AnimatePresence mode="wait" initial={false}>
        <motion.div key={key} initial={reduce ? false : { opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={reduce ? { opacity: 0 } : { opacity: 0, y: -4, transition: { duration: 0.12 } }}
          transition={{ duration: 0.2 }}>
          {ask.phase === "idle" && (
            <p className="text-sm text-subtle">Add a filing or PDF, then ask a question. Answers cite the passages they draw on.</p>
          )}
          {ask.phase === "asking" && (
            <div className="rounded-md border border-border p-3">
              <LoadingText>Finding an answer</LoadingText>
              <p className="mb-2 text-xs text-muted">Searching the documents and asking Gemini…</p>
              <div className="flex flex-col gap-2" aria-hidden><Skeleton className="h-3.5 w-full" /><Skeleton className="h-3.5 w-5/6" /><Skeleton className="h-3.5 w-2/3" /></div>
            </div>
          )}
          {ask.phase === "error" && (
            <div role="alert" className="flex flex-wrap items-start gap-x-3 gap-y-2 rounded-md border border-border p-3 text-sm">
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-loss" aria-hidden />
              <div className="min-w-0 flex-1">
                <p className="font-medium text-text">{ask.message}</p>
                {ask.detail && <p className="mt-1 line-clamp-3 break-words font-mono text-2xs text-subtle" title={ask.detail}>{ask.detail}</p>}
              </div>
              <Button size="sm" variant="secondary" onClick={onRetry}>Try again</Button>
            </div>
          )}
          {ask.phase === "answered" && (NO_DOCS.test(ask.answer.answer) && ask.answer.citations.length === 0 ? (
            <div className="rounded-md border border-dashed border-border p-3 text-sm">
              <p className="font-medium text-text">No documents yet</p>
              <p className="mt-0.5 text-muted">Import a filing or upload a PDF above, then ask again.</p>
            </div>
          ) : (
            <Answer answer={ask.answer} />
          ))}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}

function Answer({ answer }: { answer: RagAnswer }) {
  return (
    <div className="rounded-md border border-border">
      <p className="whitespace-pre-wrap px-3 py-3 text-sm leading-relaxed text-text">{answer.answer || "Gemini returned an empty answer."}</p>
      {answer.citations.length > 0 && (
        <div className="border-t border-border px-3 py-3">
          <p className="text-xs font-medium text-muted">Passages used</p>
          <ol className="mt-2 flex flex-col gap-2">
            {answer.citations.map((c, i) => (
              <li key={i} className="rounded-sm bg-surface-2/60 px-2.5 py-2 text-xs">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="min-w-0 truncate font-medium text-text">{c.source || "Unknown source"}</span>
                  {Number.isFinite(c.score) && <span className="num shrink-0 text-subtle">relevance {c.score.toFixed(2)}</span>}
                </div>
                <p className="mt-1 line-clamp-2 text-muted">{c.text}</p>
              </li>
            ))}
          </ol>
        </div>
      )}
    </div>
  );
}
