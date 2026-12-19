import { forwardRef } from "react";
import { cn } from "./cn";

export interface IconButtonProps extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, "aria-label"> {
  /** Required: what the button does, read by screen readers and shown as a tooltip. */
  label: string;
  size?: "sm" | "md";
  variant?: "ghost" | "outline";
}

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { label, size = "md", variant = "ghost", className, type = "button", title, ...rest }, ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      aria-label={label}
      title={title ?? label}
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-md text-muted transition-colors hover:bg-surface-2 hover:text-text disabled:opacity-50",
        size === "sm" ? "size-8" : "size-10",
        variant === "outline" && "border border-border",
        className,
      )}
      {...rest}
    />
  );
});
