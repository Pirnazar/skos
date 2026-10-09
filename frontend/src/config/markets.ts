import type { CurrencyCode } from "@/domain/models/money";
import type { Locale, MarketCode } from "@/domain/models/common";

/**
 * Конфигурация рынков (страна продаж + валюта + формат телефона + регионы + правила checkout).
 * Рынок выбирается отдельно от языка: русский интерфейс может работать и с TMT, и с RUB.
 * Способы доставки и оплаты сюда НЕ входят — они приходят из CheckoutRepository (backend).
 */
export interface MarketConfig {
  readonly code: MarketCode;
  readonly currency: CurrencyCode;
  readonly defaultLocale: Locale;
  readonly phone: {
    /** Код страны без «+». */
    readonly countryCode: string;
    /** Количество цифр национального номера. */
    readonly nationalDigits: number;
    readonly placeholder: string;
    /** Национальный номер, начинающийся с 8, приводится к коду страны (для РФ). */
    readonly trunkPrefix?: string;
  };
  readonly regions: readonly string[];
  readonly checkout: {
    readonly emailRequired: boolean;
    readonly postalCodeRequired: boolean;
    readonly postalCodePattern: string | null;
  };
}

export const MARKETS: Readonly<Record<MarketCode, MarketConfig>> = {
  TM: {
    code: "TM",
    currency: "TMT",
    defaultLocale: "ru",
    phone: { countryCode: "993", nationalDigits: 8, placeholder: "+993 6X XX XX XX" },
    regions: ["ag", "ah", "bn", "dz", "lb", "mr"],
    checkout: { emailRequired: false, postalCodeRequired: false, postalCodePattern: "^\\d{6}$" },
  },
  RU: {
    code: "RU",
    currency: "RUB",
    defaultLocale: "ru",
    phone: { countryCode: "7", nationalDigits: 10, placeholder: "+7 9XX XXX-XX-XX", trunkPrefix: "8" },
    // Регионы РФ — сокращённый список для разработки; полный справочник должен прийти из backend.
    regions: ["msk", "mo", "spb", "lo", "krd", "svr", "tat", "nsk", "other"],
    // Для РФ email нужен для электронного чека (требует подтверждения юристом/бухгалтерией).
    checkout: { emailRequired: true, postalCodeRequired: true, postalCodePattern: "^\\d{6}$" },
  },
};

export function getMarketConfig(code: MarketCode): MarketConfig {
  return MARKETS[code];
}

/** Нормализует телефон в формат E.164 (+99365123456) или возвращает null. */
export function normalizePhone(input: string, market: MarketConfig): string | null {
  let digits = input.replace(/\D/g, "");
  const { countryCode, nationalDigits, trunkPrefix } = market.phone;
  if (trunkPrefix && digits.length === nationalDigits + trunkPrefix.length && digits.startsWith(trunkPrefix)) {
    digits = countryCode + digits.slice(trunkPrefix.length);
  }
  if (digits.length === nationalDigits) digits = countryCode + digits;
  if (digits.length !== countryCode.length + nationalDigits || !digits.startsWith(countryCode)) return null;
  return `+${digits}`;
}
