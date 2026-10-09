"use client";

import { discountPercent, formatMoney, type Money } from "@/domain/models/money";
import { useI18n } from "@/i18n/client";
import { cn } from "@/lib/utils";

/**
 * Цена товара. Если цены в валюте рынка нет — «Цена уточняется» (никакой конвертации).
 * Старая цена и скидка — только если они пришли в данных и старая цена действительно выше.
 */
export function Price({
  price,
  compareAt,
  className,
  size = "md",
  showDiscount = true,
}: {
  price: Money | null;
  compareAt?: Money | null;
  className?: string;
  size?: "sm" | "md" | "lg";
  showDiscount?: boolean;
}) {
  const { t, f } = useI18n();
  if (!price) {
    return (
      <span className={cn("text-grey", size === "lg" ? "text-base font-semibold" : "text-[13px] font-medium", className)} title={t.common.priceUnavailableHint}>
        {t.common.priceUnavailable}
      </span>
    );
  }
  const discount = discountPercent(price, compareAt);
  return (
    <span className={cn("inline-flex flex-wrap items-baseline gap-x-2 tabular", className)}>
      <span
        className={cn(
          "font-bold whitespace-nowrap",
          size === "sm" && "text-[13px]",
          size === "md" && "text-sm md:text-[15px]",
          size === "lg" && "text-lg md:text-[22px]",
          discount !== null && "text-accent",
        )}
      >
        {formatMoney(price)}
      </span>
      {discount !== null && compareAt ? (
        <>
          <s className="text-[13px] font-medium whitespace-nowrap text-grey">
            <span className="sr-only">{t.common.oldPrice}: </span>
            {formatMoney(compareAt)}
          </s>
          {showDiscount ? (
            <span className="bg-sand px-1.5 py-0.5 text-[11px] font-bold text-ink">{f(t.common.discount, { n: discount })}</span>
          ) : null}
        </>
      ) : null}
    </span>
  );
}
