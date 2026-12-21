import * as React from "react";
import { cn } from "@/lib/utils/cn";

// Number fields get the phone's numeric keyboard (auditoria mobile U15): "decimal" (digits + the
// locale's comma) for money/percentages, "numeric" (digits only) for whole numbers like a day or
// an installment count — told apart by `step` (whole when absent or an integer step). Explicit
// inputMode/enterKeyHint props still win.
function numberKeyboard(props: React.InputHTMLAttributes<HTMLInputElement>): Pick<React.InputHTMLAttributes<HTMLInputElement>, "inputMode" | "enterKeyHint"> {
  if (props.type !== "number") return {};
  const step = props.step === undefined ? undefined : Number(props.step);
  const whole = step === undefined ? props.min !== undefined && Number.isInteger(Number(props.min)) && Number(props.min) >= 1 : Number.isInteger(step);
  return { inputMode: whole ? "numeric" : "decimal", enterKeyHint: "done" };
}

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, ...props }, ref) => (
    <input
      ref={ref}
      {...numberKeyboard(props)}
      className={cn(
        "w-full min-h-9 rounded-none border border-divider bg-surface px-2.5 py-1.5 text-base text-text placeholder:text-text/40 sm:text-sm",
        "hover:border-text/45 focus-visible:border-accent focus-visible:outline-none",
        "disabled:opacity-45 disabled:cursor-not-allowed",
        className
      )}
      {...props}
    />
  )
);
Input.displayName = "Input";

export const Textarea = React.forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(
  ({ className, ...props }, ref) => (
    <textarea
      ref={ref}
      className={cn(
        "w-full min-h-[90px] resize-y rounded-none border border-divider bg-surface px-2.5 py-1.5 text-base text-text placeholder:text-text/40 sm:text-sm",
        "hover:border-text/45 focus-visible:border-accent focus-visible:outline-none",
        className
      )}
      {...props}
    />
  )
);
Textarea.displayName = "Textarea";

export function Label({ className, ...props }: React.LabelHTMLAttributes<HTMLLabelElement>) {
  return <label className={cn("mb-1 block text-xs text-text/70", className)} {...props} />;
}

export function Field({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("flex flex-col gap-1", className)} {...props} />;
}

export function FieldError({ children }: { children?: string | null }) {
  if (!children) return null;
  return <p className="text-xs text-danger-600">{children}</p>;
}
