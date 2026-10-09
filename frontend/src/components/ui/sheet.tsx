"use client";

import * as React from "react";
import { Dialog } from "radix-ui";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Диалог / выдвижная панель на Radix Dialog: фокус-ловушка, Esc, aria-modal, возврат фокуса.
 * side="bottom" — мобильный bottom sheet (фильтры, выбор размера); "right"/"left" — панели;
 * "center" — модальное окно (таблица размеров).
 */
export const SheetRoot = Dialog.Root;
export const SheetTrigger = Dialog.Trigger;
export const SheetClose = Dialog.Close;

type Side = "bottom" | "right" | "left" | "center" | "full";

const sideClasses: Record<Side, string> = {
  bottom: "inset-x-0 bottom-0 max-h-[90dvh] animate-sheet",
  right: "inset-y-0 right-0 h-dvh w-full max-w-md animate-fade",
  left: "inset-y-0 left-0 h-dvh w-full max-w-md animate-fade",
  center: "top-1/2 left-1/2 max-h-[85dvh] w-[680px] max-w-[calc(100vw-24px)] -translate-x-1/2 -translate-y-1/2 shadow-lg animate-fade",
  full: "inset-0 animate-fade",
};

export interface SheetContentProps extends Omit<React.ComponentProps<typeof Dialog.Content>, "title"> {
  side?: Side;
  title: React.ReactNode;
  description?: React.ReactNode;
  hideTitle?: boolean;
  closeLabel: string;
  footer?: React.ReactNode;
  bodyClassName?: string;
}

export function SheetContent({
  side = "bottom",
  title,
  description,
  hideTitle = false,
  closeLabel,
  footer,
  className,
  bodyClassName,
  children,
  ...props
}: SheetContentProps) {
  return (
    <Dialog.Portal>
      <Dialog.Overlay className="fixed inset-0 z-[60] bg-ink/40 animate-fade" />
      <Dialog.Content
        className={cn("fixed z-[61] flex flex-col bg-bg text-ink outline-none", sideClasses[side], className)}
        {...props}
      >
        <div
          className={cn(
            "flex min-h-16 shrink-0 items-center justify-between gap-4 border-b-2 border-divider px-4 md:px-6",
            hideTitle && "sr-only",
          )}
        >
          <Dialog.Title className="text-xl font-semibold tracking-tight">{title}</Dialog.Title>
          <Dialog.Close
            aria-label={closeLabel}
            className="-mr-3 flex size-11 items-center justify-center text-ink hover:text-accent"
          >
            <X className="size-[22px]" aria-hidden />
          </Dialog.Close>
        </div>
        {description ? (
          <Dialog.Description className="sr-only">{description}</Dialog.Description>
        ) : (
          <Dialog.Description className="sr-only">{title}</Dialog.Description>
        )}
        <div className={cn("min-h-0 flex-1 overflow-y-auto overscroll-contain", bodyClassName)}>{children}</div>
        {footer ? <div className="shrink-0 border-t border-line bg-bg px-4 py-3 md:px-6">{footer}</div> : null}
      </Dialog.Content>
    </Dialog.Portal>
  );
}
