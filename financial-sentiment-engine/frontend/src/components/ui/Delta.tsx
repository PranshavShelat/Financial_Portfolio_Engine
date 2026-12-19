import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";
import { direction, formatMoney, formatPercent } from "@/lib/format";
import { cn } from "./cn";

export interface DeltaProps {
  value: number | null | undefined;
  kind?: "percent" | "money";
  currency?: string;
  /** Show the arrow icon (default true). */
  icon?: boolean;
  /** "text": coloured text; "pill": coloured text on a soft background. */
  variant?: "text" | "pill";
  className?: string;
}

/** A price change: always signed (+ / −), green up, red down, plus an arrow and screen-reader wording. */
export function Delta({ value, kind = "percent", currency = "USD", icon = true, variant = "text", className }: DeltaProps) {
  const d = direction(value);
  const text = kind === "percent" ? formatPercent(value) : formatMoney(value, currency, { signed: true });
  const Icon = d === "up" ? ArrowUpRight : d === "down" ? ArrowDownRight : Minus;
  return (
    <span
      className={cn(
        "num inline-flex items-center gap-0.5 whitespace-nowrap font-medium",
        d === "up" ? "text-gain" : d === "down" ? "text-loss" : "text-muted",
        variant === "pill" && cn("rounded-sm px-1.5 py-0.5", d === "up" ? "bg-gain-soft" : d === "down" ? "bg-loss-soft" : "bg-surface-2"),
        className,
      )}
    >
      {icon && value != null && <Icon className="size-[1em] shrink-0" aria-hidden />}
      <span className="sr-only">{d === "up" ? "up " : d === "down" ? "down " : ""}</span>
      {text}
    </span>
  );
}
