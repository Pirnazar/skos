"use client";

import { createContext, useContext, useMemo, type ReactNode } from "react";
import type { Locale } from "./config";
import { localePath } from "./config";
import type { Dictionary } from "./dictionaries/ru";
import { format, plural, type PluralForms, type TemplateVars } from "./format";

interface I18nValue {
  readonly locale: Locale;
  readonly t: Dictionary;
}

const I18nContext = createContext<I18nValue | null>(null);

export function I18nProvider({ locale, dictionary, children }: { locale: Locale; dictionary: Dictionary; children: ReactNode }) {
  const value = useMemo(() => ({ locale, t: dictionary }), [locale, dictionary]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n() {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error("useI18n должен использоваться внутри I18nProvider");
  const { locale, t } = ctx;
  return {
    locale,
    t,
    f: format,
    p: (n: number, forms: PluralForms, vars?: TemplateVars) => plural(locale, n, forms, vars),
    href: (path: string) => localePath(locale, path),
  };
}
