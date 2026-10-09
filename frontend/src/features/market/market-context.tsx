"use client";

import { createContext, useCallback, useContext, useMemo, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import type { MarketCode } from "@/domain/models/common";
import { MARKETS, type MarketConfig } from "@/config/markets";
import { publicEnv } from "@/config/public-env";
import { MARKET_COOKIE, MARKET_COOKIE_MAX_AGE } from "@/lib/market-cookie";

interface MarketValue {
  readonly market: MarketConfig;
  readonly enabled: readonly MarketCode[];
  readonly isSwitching: boolean;
  readonly setMarket: (code: MarketCode) => void;
}

const MarketContext = createContext<MarketValue | null>(null);

/**
 * Рынок (страна продаж и валюта) выбирается отдельно от языка.
 * Выбор хранится в функциональной cookie, сервер перерисовывает страницу с ценами нужного рынка.
 */
export function MarketProvider({ code, children }: { code: MarketCode; children: ReactNode }) {
  const router = useRouter();
  const [isSwitching, startTransition] = useTransition();

  const setMarket = useCallback(
    (next: MarketCode) => {
      if (next === code || !publicEnv.enabledMarkets.includes(next)) return;
      document.cookie = `${MARKET_COOKIE}=${next}; path=/; max-age=${MARKET_COOKIE_MAX_AGE}; samesite=lax`;
      startTransition(() => router.refresh());
    },
    [code, router],
  );

  const value = useMemo(
    () => ({ market: MARKETS[code], enabled: publicEnv.enabledMarkets, isSwitching, setMarket }),
    [code, isSwitching, setMarket],
  );
  return <MarketContext.Provider value={value}>{children}</MarketContext.Provider>;
}

export function useMarket(): MarketValue {
  const ctx = useContext(MarketContext);
  if (!ctx) throw new Error("useMarket должен использоваться внутри MarketProvider");
  return ctx;
}
