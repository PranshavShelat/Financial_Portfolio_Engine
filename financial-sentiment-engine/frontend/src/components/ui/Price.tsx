"use client";
import { useState } from "react";
import { motion, useReducedMotion } from "framer-motion";
import { formatMoney } from "@/lib/format";
import { cn } from "./cn";

export interface PriceProps {
  value: number | null | undefined;
  currency?: string;
  className?: string;
  /** Briefly tint the background green/red when the value changes (off under reduced motion). */
  flash?: boolean;
}

/** A price in its own currency, tabular, with a short highlight when it updates. */
export function Price({ value, currency = "USD", className, flash = true }: PriceProps) {
  const reduce = useReducedMotion();
  // Derived from props during render (React's recommended pattern), no effect needed.
  const [prev, setPrev] = useState(value);
  const [pulse, setPulse] = useState<{ n: number; up: boolean }>({ n: 0, up: true });
  if (value !== prev) {
    if (prev != null && value != null) setPulse((p) => ({ n: p.n + 1, up: value > prev }));
    setPrev(value);
  }
  return (
    <span className={cn("num relative inline-block rounded-sm", className)}>
      {flash && !reduce && pulse.n > 0 && (
        <motion.span
          key={pulse.n}
          aria-hidden
          className={cn("absolute -inset-x-1 inset-y-0 rounded-sm", pulse.up ? "bg-gain-soft" : "bg-loss-soft")}
          initial={{ opacity: 1 }}
          animate={{ opacity: 0 }}
          transition={{ duration: 1.1, ease: "easeOut" }}
        />
      )}
      <span className="relative">{formatMoney(value, currency)}</span>
    </span>
  );
}
