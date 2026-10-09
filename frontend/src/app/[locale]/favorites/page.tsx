import type { Metadata } from "next";
import { getI18n, resolveLocale } from "@/i18n/server";
import { pageMetadata } from "@/lib/seo";
import { ROUTES } from "@/config/navigation";
import { FavoritesView } from "@/components/favorites/favorites-view";

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = resolveLocale((await params).locale);
  const { t } = getI18n(locale);
  return pageMetadata({ locale, path: ROUTES.favorites, title: t.favorites.title, description: t.meta.defaultDescription, noIndex: true });
}

export default async function FavoritesPage({ params }: Props) {
  const { t } = getI18n(resolveLocale((await params).locale));
  return (
    <div className="container-skos pt-7 pb-20 md:pt-10 xl:pt-14 xl:pb-28">
      <h1 className="mb-6 text-[40px] leading-none font-medium tracking-[-0.04em] md:text-5xl xl:mb-8 xl:text-[64px]">{t.favorites.title}</h1>
      <FavoritesView />
    </div>
  );
}
