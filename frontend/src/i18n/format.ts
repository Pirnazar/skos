import { LOCALE_TAGS, type Locale } from "./config";

export interface PluralForms {
  readonly one: string;
  readonly few?: string;
  readonly many?: string;
  readonly other: string;
}

export type TemplateVars = Readonly<Record<string, string | number>>;

/** Подстановка {name} в шаблон. Неизвестные плейсхолдеры остаются как есть. */
export function format(template: string, vars: TemplateVars = {}): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) =>
    Object.prototype.hasOwnProperty.call(vars, key) ? String(vars[key]) : match,
  );
}

const rulesCache = new Map<Locale, Intl.PluralRules>();

function rulesFor(locale: Locale): Intl.PluralRules {
  let rules = rulesCache.get(locale);
  if (!rules) {
    rules = new Intl.PluralRules(LOCALE_TAGS[locale].intl);
    rulesCache.set(locale, rules);
  }
  return rules;
}

/** Склонение по числу: plural("ru", 5, {one:"{n} товар", few:"{n} товара", many:"{n} товаров", other:"{n} товара"}). */
export function plural(locale: Locale, n: number, forms: PluralForms, vars: TemplateVars = {}): string {
  const category = rulesFor(locale).select(n);
  const template =
    (category === "one" && forms.one) ||
    (category === "few" && forms.few) ||
    (category === "many" && forms.many) ||
    forms.other;
  return format(template, { n, ...vars });
}

/** Помощник для словарей: фиксирует тип PluralForms. */
export const pl = (forms: PluralForms): PluralForms => forms;
