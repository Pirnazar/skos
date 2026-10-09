import type { Metadata } from "next";
import { publicEnv } from "@/config/public-env";
import { LOCALES, LOCALE_TAGS, localePath, type Locale } from "@/i18n/config";

/** Абсолютный URL на основе NEXT_PUBLIC_SITE_URL. */
export function absoluteUrl(path: string): string {
  return `${publicEnv.siteUrl}${path.startsWith("/") ? path : `/${path}`}`;
}

/**
 * Метаданные страницы: canonical, hreflang (ru, tk, x-default), Open Graph.
 * path — путь без префикса языка ("/catalog", "/product/slug").
 */
export function pageMetadata({
  locale,
  path,
  title,
  description,
  images,
  noIndex = false,
  type = "website",
}: {
  locale: Locale;
  path: string;
  title: string;
  description: string;
  images?: readonly { url: string; width?: number; height?: number; alt?: string }[];
  noIndex?: boolean;
  type?: "website" | "article";
}): Metadata {
  const languages: Record<string, string> = {};
  for (const l of LOCALES) languages[LOCALE_TAGS[l].hreflang] = absoluteUrl(localePath(l, path));
  languages["x-default"] = absoluteUrl(localePath("ru", path));

  return {
    title,
    description,
    alternates: { canonical: absoluteUrl(localePath(locale, path)), languages },
    openGraph: {
      type,
      siteName: "SKOS",
      locale: LOCALE_TAGS[locale].og,
      alternateLocale: LOCALES.filter((l) => l !== locale).map((l) => LOCALE_TAGS[l].og),
      url: absoluteUrl(localePath(locale, path)),
      title,
      description,
      images: images?.map((img) => ({ ...img, url: absoluteUrl(img.url) })),
    },
    robots: noIndex ? { index: false, follow: true } : undefined,
  };
}

/** JSON-LD в <script>: экранируем «<», чтобы данные не могли закрыть тег. */
export function jsonLd(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}
