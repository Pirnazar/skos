"use client";

import type { StockStatus } from "@/domain/models/product";
import { useI18n } from "@/i18n/client";
import { cn } from "@/lib/utils";

export function StockIndicator({ status, label, className }: { status: StockStatus; label?: string; className?: string }) {
  const { t } = useI18n();
  const text =
    label ?? (status === "out_of_stock" ? t.common.outOfStock : status === "low_stock" ? t.common.lowStockShort : t.common.inStock);
  return (
    <span
      className={cn(
        "flex items-center gap-1.5 text-xs",
        status === "out_of_stock" && "text-muted",
        status === "low_stock" && "text-sand-deep",
        status === "in_stock" && "text-grey",
        className,
      )}
    >
      <span
        aria-hidden
        className={cn(
          "size-1.5 shrink-0",
          status === "out_of_stock" && "bg-muted",
          status === "low_stock" && "bg-sand",
          status === "in_stock" && "bg-accent",
        )}
      />
      {text}
    </span>
  );
}
