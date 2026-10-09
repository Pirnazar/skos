/**
 * Денежная модель SKOS.
 *
 * Все суммы хранятся в целых минорных единицах (тенге/копейки) — никакой арифметики с float.
 * Конвертации валют нет и не будет на frontend: цена в валюте рынка либо известна, либо отсутствует.
 */

export const CURRENCIES = ["TMT", "RUB"] as const;
export type CurrencyCode = (typeof CURRENCIES)[number];

export interface Money {
  /** Целое число минорных единиц (1 TMT = 100 тенге, 1 RUB = 100 копеек). */
  readonly amount: number;
  readonly currency: CurrencyCode;
}

export const CURRENCY_MINOR_DIGITS: Readonly<Record<CurrencyCode, number>> = {
  TMT: 2,
  RUB: 2,
};

export class MoneyError extends Error {
  override name = "MoneyError";
}

export function isCurrencyCode(value: unknown): value is CurrencyCode {
  return typeof value === "string" && (CURRENCIES as readonly string[]).includes(value);
}

function assertMinorUnits(amount: number): void {
  if (!Number.isSafeInteger(amount)) {
    throw new MoneyError(`Сумма должна быть целым числом минорных единиц, получено: ${amount}`);
  }
}

export function money(amount: number, currency: CurrencyCode): Money {
  assertMinorUnits(amount);
  return { amount, currency };
}

export function zero(currency: CurrencyCode): Money {
  return { amount: 0, currency };
}

/**
 * Разбирает сумму в основных единицах из строки («350», «350.5», «1 290,90») без float-арифметики.
 * Возвращает null, если строка не является корректной суммой.
 */
export function parseMajor(input: string, currency: CurrencyCode): Money | null {
  const normalized = input.replace(/[\s  ]/g, "").replace(",", ".");
  const digits = CURRENCY_MINOR_DIGITS[currency];
  const match = new RegExp(`^(\\d{1,12})(?:\\.(\\d{1,${digits}}))?$`).exec(normalized);
  if (!match) return null;
  const whole = match[1] ?? "0";
  const fraction = (match[2] ?? "").padEnd(digits, "0");
  return money(Number(whole) * 10 ** digits + Number(fraction || "0"), currency);
}

/** Целое число основных единиц → Money. Дробные основные единицы через number не принимаются. */
export function fromMajorInteger(major: number, currency: CurrencyCode): Money {
  if (!Number.isSafeInteger(major)) throw new MoneyError(`Ожидалось целое число, получено: ${major}`);
  return money(major * 10 ** CURRENCY_MINOR_DIGITS[currency], currency);
}

function assertSameCurrency(a: Money, b: Money): void {
  if (a.currency !== b.currency) {
    throw new MoneyError(`Нельзя складывать суммы в разных валютах: ${a.currency} и ${b.currency}`);
  }
}

export function add(a: Money, b: Money): Money {
  assertSameCurrency(a, b);
  return money(a.amount + b.amount, a.currency);
}

export function subtract(a: Money, b: Money): Money {
  assertSameCurrency(a, b);
  return money(a.amount - b.amount, a.currency);
}

export function multiply(a: Money, quantity: number): Money {
  if (!Number.isSafeInteger(quantity) || quantity < 0) {
    throw new MoneyError(`Количество должно быть неотрицательным целым, получено: ${quantity}`);
  }
  return money(a.amount * quantity, a.currency);
}

export function sum(items: readonly Money[], currency: CurrencyCode): Money {
  return items.reduce<Money>((acc, item) => add(acc, item), zero(currency));
}

export function compare(a: Money, b: Money): number {
  assertSameCurrency(a, b);
  return a.amount - b.amount;
}

export function equals(a: Money, b: Money): boolean {
  return a.currency === b.currency && a.amount === b.amount;
}

/** Скидка в целых процентах (округление вниз), только если старая цена действительно выше. */
export function discountPercent(price: Money, compareAt: Money | null | undefined): number | null {
  if (!compareAt || compareAt.currency !== price.currency || compareAt.amount <= price.amount) return null;
  return Math.floor(((compareAt.amount - price.amount) * 100) / compareAt.amount);
}

const THIN_NBSP = " ";

const CURRENCY_PATTERN: Readonly<Record<CurrencyCode, string>> = {
  TMT: "{n} TMT",
  RUB: "{n} ₽",
};

function groupThousands(integer: string): string {
  return integer.replace(/\B(?=(\d{3})+(?!\d))/g, THIN_NBSP);
}

/** Форматирует сумму: «1 290 TMT», «2 490,50 ₽». Дробная часть выводится только если она не нулевая. */
export function formatMoney(value: Money): string {
  const digits = CURRENCY_MINOR_DIGITS[value.currency];
  const negative = value.amount < 0;
  const abs = Math.abs(value.amount);
  const base = 10 ** digits;
  const whole = Math.floor(abs / base);
  const fraction = abs % base;
  let text = groupThousands(String(whole));
  if (fraction !== 0) text += "," + String(fraction).padStart(digits, "0");
  return (negative ? "−" : "") + CURRENCY_PATTERN[value.currency].replace("{n}", text);
}

/** Сумма в основных единицах строкой для machine-readable мест (JSON-LD): «350.00». */
export function toDecimalString(value: Money): string {
  const digits = CURRENCY_MINOR_DIGITS[value.currency];
  const base = 10 ** digits;
  const abs = Math.abs(value.amount);
  const text = `${Math.floor(abs / base)}.${String(abs % base).padStart(digits, "0")}`;
  return value.amount < 0 ? `-${text}` : text;
}
