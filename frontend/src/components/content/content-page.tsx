import type { Metadata } from "next";
import { FileWarning } from "lucide-react";
import type { Locale } from "@/i18n/config";
import { getI18n, resolveLocale } from "@/i18n/server";
import { CONTENT_PAGES } from "@/content/pages";
import { ROUTES, type ContentPageKey } from "@/config/navigation";
import { siteConfig } from "@/config/site";
import { pageMetadata } from "@/lib/seo";
import { Breadcrumbs } from "@/components/common/breadcrumbs";
import { Notice } from "@/components/ui/misc";

export function contentPageMetadata(key: ContentPageKey) {
  return async ({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> => {
    const locale = resolveLocale((await params).locale);
    const { t } = getI18n(locale);
    const page = CONTENT_PAGES[locale][key];
    return pageMetadata({
      locale,
      path: ROUTES[key],
      title: t.pages[key],
      description: page.intro ?? page.sections[0]?.paragraphs[0]?.slice(0, 160) ?? t.meta.defaultDescription,
      // Черновики не индексируются, чтобы не публиковать их как действующие правила.
      noIndex: page.status === "placeholder",
    });
  };
}

export function ContentPageView({ locale, pageKey }: { locale: Locale; pageKey: ContentPageKey }) {
  const { t, href } = getI18n(locale);
  const page = CONTENT_PAGES[locale][pageKey];
  const seller = siteConfig.seller;

  return (
    <article className="container-skos pt-3 pb-20 xl:pt-5 xl:pb-28">
      <Breadcrumbs label={t.nav.breadcrumbs} items={[{ label: t.nav.home, href: href(ROUTES.home) }, { label: t.pages[pageKey] }]} />
      <div className="mt-4 grid gap-8 xl:grid-cols-12 xl:gap-6">
        <header className="flex flex-col gap-5 xl:col-span-4">
          <h1 className="text-[40px] leading-none font-medium tracking-[-0.04em] md:text-5xl xl:text-[56px]">{t.pages[pageKey]}</h1>
          {page.intro ? <p className="text-lg text-grey">{page.intro}</p> : null}
        </header>
        <div className="flex max-w-[720px] flex-col gap-8 xl:col-span-7 xl:col-start-6">
          {page.status === "placeholder" ? (
            <Notice tone="sand" role="note" icon={<FileWarning />}>
              <b className="mr-1">{t.common.draftBadge}.</b>
              {t.pages.placeholderBanner}
            </Notice>
          ) : null}
          {page.sections.map((section, i) => (
            <section key={section.heading ?? i} className="flex flex-col gap-3 border-t-2 border-divider pt-5">
              {section.heading ? <h2 className="text-xl font-semibold tracking-tight">{section.heading}</h2> : null}
              {section.paragraphs.map((text) => (
                <p key={text} className="text-[15px] leading-relaxed text-grey">
                  {text}
                </p>
              ))}
            </section>
          ))}
          {page.showSeller ? (
            <section className="flex flex-col gap-3 border-t-2 border-divider pt-5 text-[15px]">
              <h2 className="text-xl font-semibold tracking-tight">{t.pages.sellerTitle}</h2>
              {seller ? (
                <dl className="grid gap-x-4 gap-y-1 md:grid-cols-[220px_1fr]">
                  {(Object.keys(t.pages.sellerFields) as (keyof typeof t.pages.sellerFields)[]).map((field) => (
                    <div key={field} className="contents">
                      <dt className="text-grey">{t.pages.sellerFields[field]}</dt>
                      <dd>{seller[field]}</dd>
                    </div>
                  ))}
                </dl>
              ) : (
                <p className="text-grey">{t.pages.sellerMissing}</p>
              )}
            </section>
          ) : null}
        </div>
      </div>
    </article>
  );
}
