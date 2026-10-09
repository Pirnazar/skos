import "server-only";
import { cookies } from "next/headers";
import type { Locale, MarketCode, RequestContext } from "@/domain/models/common";
import { isEnabledMarket, publicEnv } from "@/config/public-env";
import { MARKET_COOKIE } from "@/lib/market-cookie";

/** Рынок из cookie (выбирается пользователем в подвале / checkout), иначе рынок по умолчанию. */
export async function getMarket(): Promise<MarketCode> {
  const store = await cookies();
  const value = store.get(MARKET_COOKIE)?.value;
  return isEnabledMarket(value) ? value : publicEnv.defaultMarket;
}

export async function getRequestContext(locale: Locale, signal?: AbortSignal): Promise<RequestContext> {
  return { locale, market: await getMarket(), signal };
}
