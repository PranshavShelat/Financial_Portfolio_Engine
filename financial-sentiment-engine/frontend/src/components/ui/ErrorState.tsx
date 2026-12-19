import { AlertTriangle, RotateCw } from "lucide-react";
import { Button } from "./Button";
import { cn } from "./cn";

export interface ErrorStateProps {
  title?: string;
  description?: React.ReactNode;
  onRetry?: () => void;
  retrying?: boolean;
  className?: string;
  /** "block": centred in a panel; "inline": one compact row. */
  variant?: "block" | "inline";
}

export function ErrorState({ title = "Something went wrong", description, onRetry, retrying, className, variant = "block" }: ErrorStateProps) {
  if (variant === "inline") {
    return (
      <div role="alert" className={cn("flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md border border-border bg-surface px-3 py-2.5 text-sm", className)}>
        <AlertTriangle className="size-4 shrink-0 text-loss" aria-hidden />
        <span className="min-w-0 flex-1"><span className="font-medium text-text">{title}</span>{description && <span className="text-muted"> {description}</span>}</span>
        {onRetry && <Button size="sm" variant="secondary" onClick={onRetry} loading={retrying}>{!retrying && <RotateCw className="size-3.5" aria-hidden />}Try again</Button>}
      </div>
    );
  }
  return (
    <div role="alert" className={cn("flex flex-col items-center gap-3 px-6 py-12 text-center", className)}>
      <div className="flex size-10 items-center justify-center rounded-md border border-border bg-loss-soft text-loss" aria-hidden><AlertTriangle className="size-5" /></div>
      <div className="max-w-md">
        <p className="font-semibold text-text">{title}</p>
        {description && <p className="mt-1 text-sm text-muted">{description}</p>}
      </div>
      {onRetry && <Button variant="secondary" onClick={onRetry} loading={retrying}>{!retrying && <RotateCw className="size-4" aria-hidden />}Try again</Button>}
    </div>
  );
}
