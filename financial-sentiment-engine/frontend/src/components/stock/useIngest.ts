"use client";
// Adding documents to the Q&A store:
//   auto   GET  /api/rag/ingest/auto/{us|india}/{t}  server-sent events {step: 1–5, message}; step −1 is an error
//   manual POST /api/rag/ingest/manual?ticker={t}     a PDF upload
import { useCallback, useEffect, useRef, useState } from "react";
import { API_BASE, api, ApiError } from "@/lib/api";
import { exchangeFor } from "@/lib/market";

export type IngestState =
  | { phase: "idle" }
  | { phase: "running"; step: number; message: string }
  | { phase: "done"; message: string }
  | { phase: "error"; message: string; detail?: string };

export const INGEST_STEPS = 5;

/** India (NSE/BSE shares and Indian indices) reads recent news; everything else asks SEC EDGAR for the latest 10-K/10-Q. */
export const ingestSource = (symbol: string) => (exchangeFor(symbol).timeZone === "Asia/Kolkata" ? "india" : "us");

function autoUrl(symbol: string) {
  return ingestSource(symbol) === "india"
    ? `${API_BASE}/api/rag/ingest/auto/india/${encodeURIComponent(symbol)}`
    : api.ragAutoIngestUrl(symbol);
}

/** Server messages are Python exceptions; turn the known ones into something a person can act on. */
function explain(raw: string): { message: string; detail?: string } {
  const text = raw.replace(/^Error:\s*/i, "").trim();
  if (/No module named ['"]?edgar/i.test(text)) {
    return { message: "Filing import isn't set up on this server: the SEC EDGAR package is missing. You can still upload a PDF.", detail: text };
  }
  if (/No module named/i.test(text)) return { message: "Document import isn't fully installed on this server.", detail: text };
  if (/No recent 10-K or 10-Q/i.test(text)) return { message: text + " Try uploading a report as a PDF." };
  return { message: text || "The import stopped with an unknown error." };
}

export function useAutoIngest(symbol: string) {
  const [state, setState] = useState<IngestState>({ phase: "idle" });
  const source = useRef<EventSource | null>(null);

  // Leaving the page or switching symbol stops listening (the server finishes the import on its own).
  useEffect(() => () => source.current?.close(), [symbol]);
  // A new symbol starts fresh.
  const [forSymbol, setForSymbol] = useState(symbol);
  if (forSymbol !== symbol) { setForSymbol(symbol); setState({ phase: "idle" }); }

  const start = useCallback(() => {
    source.current?.close();
    setState({ phase: "running", step: 0, message: "Connecting…" });
    const es = new EventSource(autoUrl(symbol));
    source.current = es;
    let finished = false;
    es.onmessage = (ev) => {
      let data: { step?: number; message?: string };
      try { data = JSON.parse(ev.data); } catch { return; }
      const step = typeof data.step === "number" ? data.step : 0;
      const message = data.message ?? "";
      if (step === -1) {
        finished = true;
        es.close();
        setState({ phase: "error", ...explain(message) });
      } else if (step >= INGEST_STEPS) {
        finished = true;
        es.close();
        setState({ phase: "done", message: message || "Documents added." });
      } else {
        setState({ phase: "running", step, message });
      }
    };
    es.onerror = () => {
      if (finished) return;
      finished = true;
      es.close();
      setState({ phase: "error", message: "Lost the connection to the document service. Check that the API is running, then try again." });
    };
  }, [symbol]);

  return { state, start };
}

export function useUpload(symbol: string) {
  const [state, setState] = useState<IngestState>({ phase: "idle" });
  const [forSymbol, setForSymbol] = useState(symbol);
  if (forSymbol !== symbol) { setForSymbol(symbol); setState({ phase: "idle" }); }

  const upload = useCallback(async (file: File) => {
    if (file.type && file.type !== "application/pdf" && !/\.pdf$/i.test(file.name)) {
      setState({ phase: "error", message: `${file.name} isn't a PDF. Choose a .pdf file.` });
      return;
    }
    setState({ phase: "running", step: 1, message: `Reading ${file.name}…` });
    try {
      const res = await api.ragIngestFile(file, symbol);
      if (!res.chunks) setState({ phase: "error", message: `No text could be read from ${file.name}. Scanned PDFs without a text layer can't be used.` });
      else setState({ phase: "done", message: `Added ${file.name}: ${res.chunks} ${res.chunks === 1 ? "page" : "pages"} read.` });
    } catch (e) {
      const msg = e instanceof ApiError ? e.message : "Upload failed.";
      setState({ phase: "error", ...(e instanceof ApiError && e.kind === "http" ? { message: `Couldn't add ${file.name}.`, detail: msg } : { message: msg }) });
    }
  }, [symbol]);

  return { state, upload };
}
