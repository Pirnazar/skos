export const LOCALES = ["ru", "tk"] as const;
export type Locale = (typeof LOCALES)[number];

export const MARKET_CODES = ["TM", "RU"] as const;
export type MarketCode = (typeof MARKET_CODES)[number];

export function isLocale(value: unknown): value is Locale {
  return typeof value === "string" && (LOCALES as readonly string[]).includes(value);
}

export function isMarketCode(value: unknown): value is MarketCode {
  return typeof value === "string" && (MARKET_CODES as readonly string[]).includes(value);
}

/**
 * Контекст запроса к источнику данных: язык ответа, рынок (валюта/страна),
 * сигнал отмены и (в будущем) токен покупателя — передаётся только на сервере.
 */
export interface RequestContext {
  readonly locale: Locale;
  readonly market: MarketCode;
  readonly signal?: AbortSignal;
  readonly accessToken?: string;
}

export interface Page<T> {
  readonly items: readonly T[];
  readonly page: number;
  readonly pageSize: number;
  readonly total: number;
}
