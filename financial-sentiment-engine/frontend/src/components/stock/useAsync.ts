"use client";
import { useCallback, useEffect, useState } from "react";

export type AsyncState<T> = {
  data: T | undefined;
  error: unknown;
  /** A request for the current key is in flight (first load or a retry). */
  loading: boolean;
  reload: () => void;
};

type Slot<T> = { key: string | null; nonce: number; data: T | undefined; error: unknown };

const isAbortError = (e: unknown) => e instanceof DOMException && e.name === "AbortError";

/**
 * Runs `load` whenever `key` changes (null: nothing to load) and keeps the answer per key, so a new symbol never
 * shows the previous one's data. `reload` retries; `poll` (ms, or a function of the data) refreshes quietly in the
 * background, and a failed refresh keeps the last good answer. `load` should be stable per key (use useCallback).
 */
export function useAsync<T>(
  key: string | null,
  load: (signal: AbortSignal) => Promise<T>,
  poll: number | null | ((data: T | undefined) => number | null) = null,
): AsyncState<T> {
  const [nonce, setNonce] = useState(0);
  const [slot, setSlot] = useState<Slot<T>>({ key: null, nonce: -1, data: undefined, error: null });
  const mine = key != null && slot.key === key;
  const pollMs = typeof poll === "function" ? poll(mine ? slot.data : undefined) : poll;

  useEffect(() => {
    if (key == null) return;
    const ctrl = new AbortController();
    load(ctrl.signal).then(
      (data) => { if (!ctrl.signal.aborted) setSlot({ key, nonce, data, error: null }); },
      (error) => {
        if (ctrl.signal.aborted || isAbortError(error)) return;
        setSlot((s) => ({ key, nonce, data: s.key === key ? s.data : undefined, error }));
      },
    );
    return () => ctrl.abort();
  }, [key, nonce, load]);

  useEffect(() => {
    if (key == null || !pollMs) return;
    let ctrl: AbortController | null = null;
    const id = setInterval(() => {
      if (document.visibilityState === "hidden") return;
      ctrl?.abort();
      const c = (ctrl = new AbortController());
      load(c.signal).then((data) => { if (!c.signal.aborted) setSlot((s) => (s.key === key ? { ...s, data, error: null } : s)); }, () => {});
    }, pollMs);
    return () => { clearInterval(id); ctrl?.abort(); };
  }, [key, pollMs, load]);

  const reload = useCallback(() => setNonce((n) => n + 1), []);
  return {
    data: mine ? slot.data : undefined,
    error: mine ? slot.error : null,
    loading: key != null && (!mine || slot.nonce !== nonce),
    reload,
  };
}
