"use client";
import { createContext, useCallback, useContext, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { CheckCircle2, AlertTriangle, Info, X } from "lucide-react";
import { cn } from "./cn";

export interface ToastOptions {
  title: string;
  description?: string;
  tone?: "success" | "error" | "info";
  /** e.g. { label: "Undo", onClick } */
  action?: { label: string; onClick: () => void };
  /** ms; default 5000 (7000 with an action). */
  duration?: number;
}
interface ToastItem extends ToastOptions { id: number }

const ToastContext = createContext<((t: ToastOptions) => void) | null>(null);

/** Shows short confirmations ("Added NVDA to your watchlist", with Undo). Announced politely to screen readers. */
export function useToast() {
  const v = useContext(ToastContext);
  if (!v) throw new Error("useToast must be used inside <ToastProvider>");
  return v;
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const next = useRef(1);
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>());
  const reduce = useReducedMotion();

  const dismiss = useCallback((id: number) => {
    setItems((xs) => xs.filter((x) => x.id !== id));
    clearTimeout(timers.current.get(id));
    timers.current.delete(id);
  }, []);
  const show = useCallback((t: ToastOptions) => {
    const id = next.current++;
    setItems((xs) => [...xs.slice(-2), { ...t, id }]);
    timers.current.set(id, setTimeout(() => dismiss(id), t.duration ?? (t.action ? 7000 : 5000)));
  }, [dismiss]);

  const value = useMemo(() => show, [show]);
  return (
    <ToastContext.Provider value={value}>
      {children}
      <div aria-live="polite" aria-relevant="additions" className="pointer-events-none fixed inset-x-3 bottom-[calc(var(--tabbar-h)+12px)] z-[60] flex flex-col items-center gap-2 sm:inset-x-auto sm:right-5 sm:bottom-5 sm:items-end">
        <AnimatePresence initial={false}>
          {items.map((t) => {
            const Icon = t.tone === "error" ? AlertTriangle : t.tone === "success" ? CheckCircle2 : Info;
            return (
              <motion.div
                key={t.id}
                layout={!reduce}
                initial={reduce ? false : { opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={reduce ? { opacity: 0 } : { opacity: 0, y: 8, transition: { duration: 0.15 } }}
                className="pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-md border border-border bg-surface px-3.5 py-3 text-sm shadow-card"
                role={t.tone === "error" ? "alert" : "status"}
              >
                <Icon className={cn("mt-0.5 size-4 shrink-0", t.tone === "error" ? "text-loss" : t.tone === "success" ? "text-gain" : "text-accent")} aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-text">{t.title}</p>
                  {t.description && <p className="mt-0.5 text-muted">{t.description}</p>}
                </div>
                {t.action && (
                  <button type="button" className="rounded-sm px-1 font-semibold text-accent hover:underline" onClick={() => { t.action!.onClick(); dismiss(t.id); }}>
                    {t.action.label}
                  </button>
                )}
                <button type="button" aria-label="Dismiss" className="-mr-1 rounded-sm p-0.5 text-subtle hover:text-text" onClick={() => dismiss(t.id)}>
                  <X className="size-4" aria-hidden />
                </button>
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  );
}
