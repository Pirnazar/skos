import { LOCALES, isLocale, type Locale } from "@/domain/models/common";

export { LOCALES, isLocale, type Locale };

export const DEFAULT_LOCALE: Locale = "ru";
export const LOCALE_COOKIE = "skos-locale";

export const LOCALE_LABELS: Readonly<Record<Locale, { short: string; native: string }>> = {
  ru: { short: "RU", native: "Русский" },
  tk: { short: "TK", native: "Türkmençe" },
};

/** BCP 47 теги для hreflang, Open Graph и Intl. */
export const LOCALE_TAGS: Readonly<Record<Locale, { hreflang: string; og: string; intl: string }>> = {
  ru: { hreflang: "ru", og: "ru_RU", intl: "ru-RU" },
  tk: { hreflang: "tk", og: "tk_TM", intl: "tk-TM" },
};

/** Путь с префиксом языка: localePath("tk", "/catalog") → "/tk/catalog". */
export function localePath(locale: Locale, path = "/"): string {
  const clean = path.startsWith("/") ? path : `/${path}`;
  return clean === "/" ? `/${locale}` : `/${locale}${clean}`;
}

/** Заменяет язык в текущем pathname, сохраняя остальную часть пути. */
export function switchLocaleInPath(pathname: string, target: Locale): string {
  const parts = pathname.split("/");
  if (isLocale(parts[1])) {
    parts[1] = target;
    return parts.join("/") || `/${target}`;
  }
  return localePath(target, pathname);
}
