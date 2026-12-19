"use client";
import { useEffect, useId, useRef } from "react";
import { X } from "lucide-react";
import { IconButton } from "./IconButton";
import { cn } from "./cn";

export interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: React.ReactNode;
  description?: React.ReactNode;
  children?: React.ReactNode;
  footer?: React.ReactNode;
  size?: "sm" | "md" | "lg";
  /** Hide the visible title (it still labels the dialog). */
  hideTitle?: boolean;
  /** On phones, open as a sheet from the bottom. */
  sheetOnMobile?: boolean;
  className?: string;
  /** Element to focus first (defaults to the first focusable inside). */
  initialFocus?: React.RefObject<HTMLElement | null>;
}

/**
 * Modal built on the native <dialog>: focus is trapped and returned by the browser, Esc closes,
 * clicking the backdrop closes, the title labels it.
 */
export function Dialog({ open, onClose, title, description, children, footer, size = "md", hideTitle, sheetOnMobile, className, initialFocus }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descId = useId();

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) {
      d.showModal();
      initialFocus?.current?.focus();
    } else if (!open && d.open) d.close();
  }, [open, initialFocus]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      aria-describedby={description ? descId : undefined}
      onClose={onClose}
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      onClick={(e) => { if (e.target === ref.current) onClose(); }}
      className={cn(
        "m-auto w-[calc(100%-1.5rem)] rounded-lg border border-border bg-surface p-0 text-text shadow-card backdrop:backdrop-blur-[1px]",
        size === "sm" ? "max-w-sm" : size === "lg" ? "max-w-2xl" : "max-w-md",
        sheetOnMobile && "max-sm:mb-0 max-sm:w-full max-sm:max-w-none max-sm:rounded-b-none",
        className,
      )}
    >
      {open && (
        <div className="flex max-h-[85dvh] flex-col">
          <div className={cn("flex items-start justify-between gap-4 px-5 pt-4", hideTitle ? "sr-only" : "pb-1")}>
            <div className="min-w-0">
              <h2 id={titleId} className="text-base font-semibold">{title}</h2>
              {description && <p id={descId} className="mt-1 text-sm text-muted">{description}</p>}
            </div>
            {!hideTitle && <IconButton label="Close" size="sm" className="-mr-2 -mt-1" onClick={onClose}><X className="size-4" aria-hidden /></IconButton>}
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
          {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-border px-5 py-3">{footer}</div>}
        </div>
      )}
    </dialog>
  );
}
