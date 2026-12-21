// Typed client for every backend endpoint. Same URLs, methods and payloads as before the redesign.
import type {
  ChartPeriod, ChartPoint, Health, LoginResponse, PortfolioItem, RagAnswer, SentimentRow, Suggestion,
  TickerSentiments, TickerSnapshot, WatchItem,
} from "./types";

export const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000";

export const TOKEN_KEY = "fse_token";
export const USER_KEY = "fse_username";

/**
 * kind:
 * - "network": the API could not be reached (server down, offline, CORS)
 * - "auth": 401, the session is missing or expired (the user is signed out automatically)
 * - "http": any other non-2xx answer; `status` and the server's `detail` message are kept
 * - "aborted": the request was cancelled through its AbortSignal
 */
export class ApiError extends Error {
  constructor(message: string, public kind: "network" | "auth" | "http" | "aborted", public status = 0) {
    super(message);
    this.name = "ApiError";
  }
}

export const isAbort = (e: unknown) => e instanceof ApiError && e.kind === "aborted";

let onUnauthorized: (() => void) | null = null;
/** Called once by the auth provider: what to do when the API answers 401 to a signed-in request. */
export function setUnauthorizedHandler(fn: (() => void) | null) { onUnauthorized = fn; }
/** For requests made outside `request` (the import stream): a 401 signs the user out the same way. */
export function notifyUnauthorized() { onUnauthorized?.(); }

export function readToken() {
  try { return localStorage.getItem(TOKEN_KEY); } catch { return null; }
}

interface RequestOptions {
  method?: "GET" | "POST" | "DELETE";
  json?: unknown;
  form?: URLSearchParams | FormData;
  auth?: boolean;
  signal?: AbortSignal;
}

async function request<T>(path: string, { method = "GET", json, form, auth = false, signal }: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = {};
  let body: BodyInit | undefined;
  if (json !== undefined) { headers["Content-Type"] = "application/json"; body = JSON.stringify(json); }
  else if (form instanceof URLSearchParams) { headers["Content-Type"] = "application/x-www-form-urlencoded"; body = form; }
  else if (form) body = form;
  if (auth) {
    const token = readToken();
    if (!token) { onUnauthorized?.(); throw new ApiError("Sign in to continue.", "auth", 401); }
    headers.Authorization = `Bearer ${token}`;
  }

  let res: Response;
  try {
    res = await fetch(API_BASE + path, { method, headers, body, signal });
  } catch (e) {
    if (signal?.aborted || (e instanceof DOMException && e.name === "AbortError")) throw new ApiError("Cancelled", "aborted");
    throw new ApiError("Can't reach the server. Check that the API is running and try again.", "network");
  }

  if (res.status === 401 && auth) {
    onUnauthorized?.();
    throw new ApiError("Your session expired. Sign in again.", "auth", 401);
  }
  if (!res.ok) {
    let detail = "";
    try { const data = await res.json(); detail = typeof data?.detail === "string" ? data.detail : ""; } catch { /* not JSON */ }
    throw new ApiError(detail || `Request failed (${res.status}).`, "http", res.status);
  }
  try {
    return (await res.json()) as T;
  } catch {
    throw new ApiError("The server sent an unreadable answer.", "http", res.status);
  }
}

const enc = encodeURIComponent;

export const api = {
  health: (signal?: AbortSignal) => request<Health>("/health", { signal }),

  // Market pulse and search
  sentiments: (signal?: AbortSignal) => request<SentimentRow[]>("/api/sentiments", { signal }),
  suggestions: (q: string, signal?: AbortSignal) => request<Suggestion[]>(`/api/suggestions?q=${enc(q)}`, { signal }),
  ticker: (symbol: string, signal?: AbortSignal) => request<TickerSnapshot>(`/api/search/${enc(symbol)}`, { signal }),
  tickerSentiments: (symbol: string, signal?: AbortSignal) => request<TickerSentiments>(`/api/search/${enc(symbol)}/sentiments`, { signal }),
  chart: (symbol: string, period: ChartPeriod, signal?: AbortSignal) => request<ChartPoint[]>(`/api/chart/${enc(symbol)}?period=${period}`, { signal }),
  summarize: (url: string, signal?: AbortSignal) => request<{ summary: string }>("/api/summarize", { method: "POST", json: { url }, signal }),

  // Accounts
  login: (username: string, password: string) =>
    request<LoginResponse>("/api/login", { method: "POST", form: new URLSearchParams({ username, password }) }),
  register: (username: string, password: string) =>
    request<{ message: string }>("/api/register", { method: "POST", json: { username, password } }),

  // Watchlist (POST toggles: adds when missing, removes when present; with `action` it does exactly that, so a
  // repeated request can't flip it back)
  watchlist: (signal?: AbortSignal) => request<WatchItem[]>("/api/watchlist", { auth: true, signal }),
  toggleWatchlist: (ticker: string, name: string, action?: "add" | "remove") =>
    request<{ message: string; status: "added" | "removed" }>("/api/watchlist", { method: "POST", json: { ticker, name, action }, auth: true }),

  // Portfolio
  portfolio: (signal?: AbortSignal) => request<PortfolioItem[]>("/api/portfolio", { auth: true, signal }),
  validatePosition: (p: { ticker: string; purchase_date: string; purchase_price: number }) =>
    request<{ valid: boolean; message: string }>("/api/portfolio/validate", { method: "POST", json: p }),
  addPosition: (p: { ticker: string; shares: number; purchase_date: string; purchase_price: number }) =>
    request<{ message: string }>("/api/portfolio", { method: "POST", json: p, auth: true }),
  sellShares: (id: number, shares: number) =>
    request<{ message: string }>(`/api/portfolio/${id}/sell`, { method: "POST", json: { shares }, auth: true }),
  deletePosition: (id: number) => request<{ message: string }>(`/api/portfolio/${id}`, { method: "DELETE", auth: true }),

  // Document Q&A (RAG): every route needs a signed-in user
  ragIngestFile: (file: File, ticker: string) => {
    const fd = new FormData();
    fd.append("file", file);
    return request<{ status: string; message: string; chunks: number }>(`/api/rag/ingest/manual?ticker=${enc(ticker)}`, { method: "POST", form: fd, auth: true });
  },
  /** Server-sent events URL for automatic filing ingestion (needs the Authorization header, so read it with fetch). */
  ragAutoIngestUrl: (ticker: string) =>
    `${API_BASE}/api/rag/ingest/auto/${/\.(NS|BO)$/i.test(ticker) ? "india" : "us"}/${enc(ticker)}`,
  ragQuery: (query: string, ticker?: string) => request<RagAnswer>("/api/rag/query", { method: "POST", json: { query, ticker }, auth: true }),
};
