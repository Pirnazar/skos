"use client";

import { Globe } from "lucide-react";
import { isMarketCode } from "@/domain/models/common";
import { useI18n } from "@/i18n/client";
import { useMarket } from "@/features/market/market-context";
import { cn } from "@/lib/utils";

/** Выбор страны продаж (валюты). Независим от языка интерфейса. */
export function MarketSelect({ inverse = false, className }: { inverse?: boolean; className?: string }) {
  const { t } = useI18n();
  const { market, enabled, setMarket, isSwitching } = useMarket();
  if (enabled.length < 2) {
    return (
      <span className={cn("flex items-center gap-2 text-[13px]", className)}>
        <Globe className="size-4" aria-hidden />
        {t.markets[market.code].country} · {market.currency}
      </span>
    );
  }
  return (
    <label className={cn("flex items-center gap-2 text-[13px]", className)} title={t.footer.marketHint}>
      <Globe className="size-4 shrink-0" aria-hidden />
      <span className="sr-only">{t.footer.market}</span>
      <select
        value={market.code}
        disabled={isSwitching}
        onChange={(event) => {
          if (isMarketCode(event.target.value)) setMarket(event.target.value);
        }}
        className={cn(
          "h-9 cursor-pointer border bg-transparent px-2 text-[13px] font-semibold",
          inverse ? "border-bg/40 text-bg [&>option]:text-ink" : "border-line text-ink",
        )}
      >
        {enabled.map((code) => (
          <option key={code} value={code}>
            {t.markets[code].country} · {t.markets[code].currency}
          </option>
        ))}
      </select>
    </label>
  );
}
