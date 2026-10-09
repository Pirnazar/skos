import type { Metadata } from "next";
import { getI18n, resolveLocale } from "@/i18n/server";
import { pageMetadata } from "@/lib/seo";
import { ROUTES } from "@/config/navigation";
import { CartView } from "@/components/cart/cart-view";

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = resolveLocale((await params).locale);
  const { t } = getI18n(locale);
  return pageMetadata({ locale, path: ROUTES.cart, title: t.cart.title, description: t.meta.defaultDescription, noIndex: true });
}

export default async function CartPage({ params }: Props) {
  const { t } = getI18n(resolveLocale((await params).locale));
  return (
    <>
      <div className="container-skos flex items-end justify-between gap-4 pt-7 pb-6 md:pt-10 xl:pt-14 xl:pb-8">
        <h1 className="text-[40px] leading-none font-medium tracking-[-0.04em] md:text-5xl xl:text-[64px]">{t.cart.title}</h1>
      </div>
      <CartView />
    </>
  );
}
