import type { Locale } from "../config";
import { ru, type Dictionary } from "./ru";
import { tk } from "./tk";

export type { Dictionary };

const DICTIONARIES: Readonly<Record<Locale, Dictionary>> = { ru, tk };

export function getDictionary(locale: Locale): Dictionary {
  return DICTIONARIES[locale];
}
