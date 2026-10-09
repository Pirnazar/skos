import { isMarketCode, type MarketCode } from "@/domain/models/common";

/**
 * Публичная конфигурация (NEXT_PUBLIC_*). Попадает в клиентский bundle — никаких секретов.
 * Значения подставляются Next.js на этапе сборки, поэтому обращения записаны явно.
 */
function parseMarkets(raw: string | undefined): MarketCode[] {
  const list = (raw ?? "TM,RU")
    .split(",")
    .map((v) => v.trim().toUpperCase())
    .filter(isMarketCode);
  return list.length > 0 ? [...new Set(list)] : ["TM"];
}

const enabledMarkets = parseMarkets(process.env.NEXT_PUBLIC_ENABLED_MARKETS);
const requestedDefault = (process.env.NEXT_PUBLIC_DEFAULT_MARKET ?? "TM").toUpperCase();

export const publicEnv = {
  siteUrl: (process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000").replace(/\/+$/, ""),
  enabledMarkets,
  defaultMarket: (isMarketCode(requestedDefault) && enabledMarkets.includes(requestedDefault)
    ? requestedDefault
    : enabledMarkets[0]) as MarketCode,
} as const;

export function isEnabledMarket(value: unknown): value is MarketCode {
  return isMarketCode(value) && publicEnv.enabledMarkets.includes(value);
}
