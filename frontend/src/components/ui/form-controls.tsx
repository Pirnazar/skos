import * as React from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

const fieldBase =
  "w-full border bg-surface px-3 text-base text-ink caret-accent placeholder:text-muted transition-colors hover:border-ink/45 focus-visible:border-accent focus-visible:outline-offset-0 disabled:opacity-45 aria-invalid:border-error";

export function Input({ className, ...props }: React.ComponentProps<"input">) {
  return <input data-slot="input" className={cn(fieldBase, "h-[52px] border-divider", className)} {...props} />;
}

export function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return (
    <textarea data-slot="textarea" className={cn(fieldBase, "min-h-24 resize-y border-divider py-3", className)} {...props} />
  );
}

/** Нативный select: доступен с клавиатуры и удобен на мобильных. */
export function NativeSelect({ className, children, ...props }: React.ComponentProps<"select">) {
  return (
    <div className="relative">
      <select
        data-slot="select"
        className={cn(fieldBase, "h-[52px] appearance-none border-divider pr-10", className)}
        {...props}
      >
        {children}
      </select>
      <ChevronDown aria-hidden className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-grey" />
    </div>
  );
}

export function Label({ className, ...props }: React.ComponentProps<"label">) {
  return <label className={cn("flex flex-col gap-1.5 text-[13px] font-semibold", className)} {...props} />;
}

export function FieldError({ id, children }: { id?: string; children?: React.ReactNode }) {
  if (!children) return null;
  return (
    <span id={id} role="alert" className="flex items-center gap-1.5 text-xs font-medium text-error">
      {children}
    </span>
  );
}

export function FieldHint({ id, children }: { id?: string; children?: React.ReactNode }) {
  if (!children) return null;
  return (
    <span id={id} className="text-xs font-normal text-grey">
      {children}
    </span>
  );
}

/** Квадратный чекбокс SKOS поверх нативного input — работает без JS и с клавиатуры. */
export function Checkbox({ className, ...props }: Omit<React.ComponentProps<"input">, "type">) {
  return (
    <span className={cn("relative inline-flex size-5 shrink-0", className)}>
      <input
        type="checkbox"
        className="peer absolute inset-0 size-full cursor-pointer appearance-none border-[1.5px] border-divider bg-transparent checked:border-accent checked:bg-accent aria-invalid:border-error"
        {...props}
      />
      <svg
        aria-hidden
        viewBox="0 0 24 24"
        className="pointer-events-none absolute inset-0 m-auto size-3.5 text-bg opacity-0 peer-checked:opacity-100"
        fill="none"
        stroke="currentColor"
        strokeWidth={3}
      >
        <path d="M5 12l5 5L20 7" />
      </svg>
    </span>
  );
}
