import { AlertTriangle } from "lucide-react";

/** A form-level error inside a dialog (server or network failure), announced when it appears. */
export function FormAlert({ children }: { children?: React.ReactNode }) {
  if (!children) return null;
  return (
    <div role="alert" className="flex items-start gap-2 rounded-md border border-loss/40 bg-loss-soft px-3 py-2.5 text-sm text-text">
      <AlertTriangle className="mt-0.5 size-4 shrink-0 text-loss" aria-hidden />
      <p className="min-w-0">{children}</p>
    </div>
  );
}

/** Reads "1,000.5" or "10" as a number; anything else is NaN. */
export function parseAmount(raw: string) {
  const s = raw.replace(/,/g, "").trim();
  return /^\d*\.?\d+$|^\d+\.$/.test(s) ? Number(s) : NaN;
}
