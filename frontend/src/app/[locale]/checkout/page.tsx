import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, Info } from "lucide-react";
import { getI18n, resolveLocale } from "@/i18n/server";
import { getRepositories } from "@/infrastructure/container";
import { getRequestContext } from "@/lib/server/request-context";
import { isMockMode } from "@/config/server-env";
import { pageMetadata } from "@/lib/seo";
import { ROUTES } from "@/config/navigation";
import { CheckoutForm } from "@/components/checkout/checkout-form";
import { Notice } from "@/components/ui/misc";

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = resolveLocale((await params).locale);
  const { t } = getI18n(locale);
  return pageMetadata({ locale, path: ROUTES.checkout, title: t.checkout.title, description: t.meta.defaultDescription, noIndex: true });
}

export default async function CheckoutPage({ params }: Props) {
  const locale = resolveLocale((await params).locale);
  const { t, href } = getI18n(locale);
  const ctx = await getRequestContext(locale);
  const repos = getRepositories();
  // Способы доставки и оплаты приходят из источника данных (конфигурация магазина / backend), не из UI.
  const [shippingMethods, paymentMethods] = await Promise.all([repos.checkout.getShippingMethods(ctx), repos.checkout.getPaymentMethods(ctx)]);
  const isDemo = isMockMode();

  return (
    <div className="container-skos pt-6 pb-20 xl:pt-10 xl:pb-28">
      <div className="mb-8 flex flex-col gap-3.5 xl:mb-10 xl:max-w-[calc(7/12*100%)]">
        <Link href={href(ROUTES.cart)} className="inline-flex min-h-11 items-center gap-2 self-start text-sm font-semibold">
          <ArrowLeft className="size-4" aria-hidden />
          {t.checkout.back}
        </Link>
        <h1 className="text-[36px] leading-none font-medium tracking-[-0.04em] md:text-5xl xl:text-[56px]">{t.checkout.title}</h1>
        {isDemo ? <Notice icon={<Info />}>{t.checkout.demoNote}</Notice> : null}
      </div>
      <CheckoutForm shippingMethods={shippingMethods} paymentMethods={paymentMethods} isDemo={isDemo} />
    </div>
  );
}
