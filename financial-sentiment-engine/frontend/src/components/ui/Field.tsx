"use client";
import { forwardRef, useId } from "react";
import { cn } from "./cn";

export const inputClass =
  "h-10 w-full rounded-md border border-border bg-surface px-3 text-sm text-text placeholder:text-subtle " +
  "transition-colors hover:border-border-strong aria-[invalid=true]:border-loss disabled:opacity-60";

export const Input = forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(function Input({ className, ...rest }, ref) {
  return <input ref={ref} className={cn(inputClass, className)} {...rest} />;
});

export interface TextFieldProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label: string;
  /** Inline error under the field; also sets aria-invalid. */
  error?: string | null;
  hint?: string;
  /** Hide the label visually (still read by screen readers). */
  hideLabel?: boolean;
}

/** Label + input + hint + inline error, linked with for/id and aria-describedby. */
export const TextField = forwardRef<HTMLInputElement, TextFieldProps>(function TextField(
  { label, error, hint, hideLabel, id, className, ...rest }, ref,
) {
  const auto = useId();
  const inputId = id ?? auto;
  const hintId = hint ? `${inputId}-hint` : undefined;
  const errorId = error ? `${inputId}-error` : undefined;
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <label htmlFor={inputId} className={cn("text-sm font-medium text-text", hideLabel && "sr-only")}>{label}</label>
      <Input ref={ref} id={inputId} aria-invalid={error ? true : undefined} aria-describedby={[errorId, hintId].filter(Boolean).join(" ") || undefined} {...rest} />
      {hint && !error && <p id={hintId} className="text-xs text-subtle">{hint}</p>}
      {error && <p id={errorId} className="text-xs font-medium text-loss">{error}</p>}
    </div>
  );
});
