import { cn } from "./cn";

export type Tone = "default" | "accent" | "gain" | "loss" | "bull" | "bear" | "neutral";
const tones: Record<Tone, string> = {
  default: "border-border bg-surface-2 text-muted",
  accent: "border-transparent bg-accent-soft text-accent",
  gain: "border-transparent bg-gain-soft text-gain",
  loss: "border-transparent bg-loss-soft text-loss",
  bull: "border-transparent bg-bull-soft text-bull",
  bear: "border-transparent bg-bear-soft text-bear",
  neutral: "border-transparent bg-neutral-soft text-neutral",
};

export function Badge({ tone = "default", className, ...rest }: React.HTMLAttributes<HTMLSpanElement> & { tone?: Tone }) {
  return <span className={cn("inline-flex items-center gap-1 rounded-sm border px-1.5 py-0.5 text-xs font-medium leading-4", tones[tone], className)} {...rest} />;
}
