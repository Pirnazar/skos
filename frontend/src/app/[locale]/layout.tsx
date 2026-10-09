import type { Metadata, Viewport } from "next";
import { Manrope } from "next/font/google";
import type { ReactNode } from "react";
import "../globals.css";
import { LOCALES, LOCALE_TAGS } from "@/i18n/config";
import { getI18n, resolveLocale } from "@/i18n/server";
import { getDictionary } from "@/i18n/dictionaries";
import { getRepositories } from "@/infrastructure/container";
import { isMockMode } from "@/config/server-env";
import { publicEnv } from "@/config/public-env";
import { getMarket } from "@/lib/server/request-context";
import { Providers } from "@/components/providers";
import { SiteHeader } from "@/components/layout/site-header";
import { SiteFooter } from "@/components/layout/site-footer";
import type { Category } from "@/domain/models/catalog";

const manrope = Manrope({
  subsets: ["latin", "latin-ext", "cyrillic"],
  variable: "--font-manrope",
  display: "swap",
});

export function generateStaticParams() {
  return LOCALES.map((locale) => ({ locale }));
}

export const viewport: Viewport = {
  themeColor: "#F6F5F0",
  width: "device-width",
  initialScale: 1,
};

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale: raw } = await params;
  const { t } = getI18n(resolveLocale(raw));
  return {
    metadataBase: new URL(publicEnv.siteUrl),
    title: { default: t.meta.defaultTitle, template: t.meta.titleTemplate },
    description: t.meta.defaultDescription,
    applicationName: "SKOS",
    formatDetection: { telephone: false },
  };
}

export default async function LocaleLayout({ children, params }: { children: ReactNode; params: Promise<{ locale: string }> }) {
  const { locale: raw } = await params;
  const locale = resolveLocale(raw);
  const i18n = getI18n(locale);
  const market = await getMarket();

  let categories: Category[] = [];
  try {
    categories = await getRepositories().categories.list({ locale, market });
  } catch (error) {
    // Подвал не должен ронять страницу: без категорий остаётся ссылка «Весь каталог».
    console.error("[layout] categories unavailable", error);
  }

  return (
    <html lang={LOCALE_TAGS[locale].hreflang} className={manrope.variable}>
      <body className="flex min-h-dvh flex-col">
        <a
          href="#main"
          className="sr-only z-[100] bg-ink px-4 py-3 text-bg focus:not-sr-only focus:fixed focus:top-2 focus:left-2"
        >
          {i18n.t.nav.skipToContent}
        </a>
        <Providers locale={locale} dictionary={getDictionary(locale)} market={market}>
          <SiteHeader />
          <main id="main" className="flex-1">
            {children}
          </main>
          <SiteFooter i18n={i18n} categories={categories} showDemoNote={isMockMode()} />
        </Providers>
      </body>
    </html>
  );
}
