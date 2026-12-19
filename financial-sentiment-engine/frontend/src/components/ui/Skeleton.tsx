import { cn } from "./cn";

/** A grey placeholder block while data loads. Give it a size with className. */
export function Skeleton({ className, ...rest }: React.HTMLAttributes<HTMLDivElement>) {
  return <div aria-hidden className={cn("animate-pulse rounded-sm bg-surface-2", className)} {...rest} />;
}

/** Screen-reader announcement to pair with skeletons. */
export function LoadingText({ children = "Loading…" }: { children?: React.ReactNode }) {
  return <span className="sr-only" role="status">{children}</span>;
}
