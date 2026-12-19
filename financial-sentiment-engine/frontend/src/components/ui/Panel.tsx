import { cn } from "./cn";

/** The basic surface: a bordered box on the page background. */
export function Panel({ className, as: As = "section", ...rest }: React.HTMLAttributes<HTMLElement> & { as?: "section" | "div" | "article" | "aside" }) {
  return <As className={cn("rounded-lg border border-border bg-surface", className)} {...rest} />;
}

/** Heading row for a panel: title on the left, actions on the right. */
export function PanelHeader({ title, description, actions, className, id }: { title: React.ReactNode; description?: React.ReactNode; actions?: React.ReactNode; className?: string; id?: string }) {
  return (
    <div className={cn("flex flex-wrap items-start justify-between gap-x-4 gap-y-2 border-b border-border px-4 py-3", className)}>
      <div className="min-w-0">
        <h2 id={id} className="text-sm font-semibold text-text">{title}</h2>
        {description && <p className="mt-0.5 text-xs text-subtle">{description}</p>}
      </div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </div>
  );
}

/** A page title with optional supporting line and actions. */
export function PageHeader({ title, description, actions, className }: { title: React.ReactNode; description?: React.ReactNode; actions?: React.ReactNode; className?: string }) {
  return (
    <div className={cn("flex flex-wrap items-end justify-between gap-x-6 gap-y-3", className)}>
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold tracking-tight text-text">{title}</h1>
        {description && <p className="mt-1 text-sm text-muted">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
