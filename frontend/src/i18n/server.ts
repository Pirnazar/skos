import "server-only";
import { notFound } from "next/navigation";
import { isLocale, localePath, type Locale } from "./config";
import { getDictionary } from "./dictionaries";
import { format, plural, type PluralForms, type TemplateVars } from "./format";

/** Проверяет сегмент [locale] из URL: неизвестный язык → 404. */
export function resolveLocale(value: string): Locale {
  if (!isLocale(value)) notFound();
  return value;
}

/** Серверный аналог useI18n для Server Components. */
export function getI18n(locale: Locale) {
  const t = getDictionary(locale);
  return {
    locale,
    t,
    f: format,
    p: (n: number, forms: PluralForms, vars?: TemplateVars) => plural(locale, n, forms, vars),
    href: (path: string) => localePath(locale, path),
  };
}

export type ServerI18n = ReturnType<typeof getI18n>;
