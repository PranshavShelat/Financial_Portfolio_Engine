import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import { cn } from "./cn";

/**
 * Data table. `stack` turns rows into labelled blocks under 640px: give each <Td> a `label`
 * (shown before the value on phones) and mark the main cell with `primary`.
 */
export function Table({ stack = false, className, ...rest }: React.TableHTMLAttributes<HTMLTableElement> & { stack?: boolean }) {
  return <table className={cn("w-full border-collapse text-sm", stack && "table-stack", className)} {...rest} />;
}
export function THead({ className, ...rest }: React.HTMLAttributes<HTMLTableSectionElement>) {
  return <thead className={cn("border-b border-border text-xs text-subtle", className)} {...rest} />;
}
export function TBody({ className, ...rest }: React.HTMLAttributes<HTMLTableSectionElement>) {
  return <tbody className={cn("[&>tr:not(:last-child)]:border-b [&>tr]:border-border", className)} {...rest} />;
}
export function Tr({ className, interactive, ...rest }: React.HTMLAttributes<HTMLTableRowElement> & { interactive?: boolean }) {
  return <tr className={cn(interactive && "transition-colors hover:bg-surface-2/60", className)} {...rest} />;
}

export type SortDir = "asc" | "desc";
export interface ThProps extends React.ThHTMLAttributes<HTMLTableCellElement> {
  align?: "left" | "right";
  /** Current sort of this column; undefined = not sorted by it. Pass onSort to make it sortable. */
  sort?: SortDir | null;
  onSort?: () => void;
}
export function Th({ align = "left", sort, onSort, className, children, ...rest }: ThProps) {
  const ariaSort = sort === "asc" ? "ascending" : sort === "desc" ? "descending" : onSort ? "none" : undefined;
  return (
    <th scope="col" aria-sort={ariaSort} className={cn("px-3 py-2.5 font-medium whitespace-nowrap first:pl-4 last:pr-4", align === "right" ? "text-right" : "text-left", className)} {...rest}>
      {onSort ? (
        <button type="button" onClick={onSort} className={cn("-mx-1 inline-flex items-center gap-1 rounded-sm px-1 hover:text-text", sort && "text-text", align === "right" && "flex-row-reverse")}>
          {children}
          {sort === "asc" ? <ArrowUp className="size-3.5" aria-hidden /> : sort === "desc" ? <ArrowDown className="size-3.5" aria-hidden /> : <ArrowUpDown className="size-3.5 opacity-50" aria-hidden />}
        </button>
      ) : children}
    </th>
  );
}

export interface TdProps extends React.TdHTMLAttributes<HTMLTableCellElement> {
  align?: "left" | "right";
  /** Column name shown before the value when the table stacks on phones. */
  label?: string;
  /** The row's main cell (ticker/name): shown as the block heading on phones. */
  primary?: boolean;
  /** Tabular figures (default on for right-aligned cells). */
  num?: boolean;
}
export function Td({ align = "left", label, primary, num, className, ...rest }: TdProps) {
  return (
    <td
      data-label={label}
      data-primary={primary ? "" : undefined}
      className={cn("px-3 py-3 align-middle first:pl-4 last:pr-4", align === "right" && "text-right", (num ?? align === "right") && "num", className)}
      {...rest}
    />
  );
}

/** Sort helper: compares numbers and strings, puts null/undefined last whatever the direction. */
export function compareBy<T>(get: (row: T) => number | string | null | undefined, dir: SortDir) {
  return (a: T, b: T) => {
    const x = get(a), y = get(b);
    if (x == null && y == null) return 0;
    if (x == null) return 1;
    if (y == null) return -1;
    const r = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y));
    return dir === "asc" ? r : -r;
  };
}
