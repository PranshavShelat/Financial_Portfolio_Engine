import { useId } from "react";
import { cn, Panel } from "@/components/ui";

/** One bento tile: a small heading, optional note and actions, then content. Labelled by its heading. */
export function Tile({ title, note, actions, className, flush, children }: {
  title: React.ReactNode;
  note?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
  /** Content runs edge to edge (lists with their own row padding). */
  flush?: boolean;
  children: React.ReactNode;
}) {
  const id = useId();
  return (
    <Panel aria-labelledby={id} className={cn("flex min-w-0 flex-col", className)}>
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1 px-4 pt-4 sm:px-5">
        <div className="min-w-0">
          <h2 id={id} className="text-sm font-semibold text-text">{title}</h2>
          {note && <p className="mt-0.5 text-xs text-subtle">{note}</p>}
        </div>
        {actions && <div className="flex items-center gap-2">{actions}</div>}
      </div>
      <div className={cn("flex min-h-0 flex-1 flex-col pt-3", flush ? "pb-1" : "px-4 pb-4 sm:px-5 sm:pb-5")}>{children}</div>
    </Panel>
  );
}
