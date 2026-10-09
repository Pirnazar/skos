import type { Metadata } from "next";
import Link from "next/link";
import { cookies } from "next/headers";
import { AlertTriangle, ArrowRight, Check, Info, SearchX } from "lucide-react";
import type { Order } from "@/domain/models/order";
import { formatMoney } from "@/domain/models/money";
import { getI18n, resolveLocale } from "@/i18n/server";
import { getRepositories } from "@/infrastructure/container";
import { getRequestContext } from "@/lib/server/request-context";
import { ORDER_COOKIE } from "@/lib/server/bff";
import { pageMetadata } from "@/lib/seo";
import { ROUTES } from "@/config/navigation";
import { Button } from "@/components/ui/button";

type Props = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = resolveLocale((await params).locale);
  const { t } = getI18n(locale);
  return pageMetadata({ locale, path: "/order/success", title: t.order.details, description: t.meta.defaultDescription, noIndex: true });
}

/**
 * Подтверждение заказа. Данные показываются только для заказа, который реально вернула операция
 * SubmitOrder в этом браузере (httpOnly cookie). Демо-заказ явно помечен как тестовый.
 */
export default async function OrderSuccessPage({ params, searchParams }: Props) {
  const locale = resolveLocale((await params).locale);
  const sp = await searchParams;
  const { t, f, href } = getI18n(locale);
  const orderId = typeof sp.order === "string" ? sp.order : null;

  let order: Order | null = null;
  const owned = orderId !== null && (await cookies()).get(ORDER_COOKIE)?.value === orderId;
  if (owned) {
    order = await getRepositories().orders.getById(orderId, await getRequestContext(locale)).catch(() => null);
  }

  if (sp.status === "failed" || order?.status === "failed") {
    return (
      <StateView icon={<AlertTriangle className="size-9" strokeWidth={1.25} aria-hidden />} title={t.order.failedTitle} text={t.order.failedText}>
        <Button asChild className="min-w-60">
          <Link href={href(ROUTES.cart)}>
            {t.order.backToCart}
            <ArrowRight className="size-[18px]" aria-hidden />
          </Link>
        </Button>
      </StateView>
    );
  }

  if (!order) {
    return (
      <StateView icon={<SearchX className="size-9" strokeWidth={1.25} aria-hidden />} title={t.order.notFoundTitle} text={t.order.notFoundText}>
        <Button asChild className="min-w-60">
          <Link href={href(ROUTES.catalog)}>
            {t.common.toCatalog}
            <ArrowRight className="size-[18px]" aria-hidden />
          </Link>
        </Button>
      </StateView>
    );
  }

  const title = order.isDemo ? t.order.titleDemo : t.order.title;
  const facts = [
    { k: t.order.number, v: order.number },
    { k: t.order.status, v: t.order.statuses[order.status] },
    { k: t.order.recipient, v: order.recipient.name },
    { k: t.order.contacts, v: [order.recipient.phone, order.recipient.email].filter(Boolean).join(" · ") },
    { k: t.order.address, v: order.recipient.addressSummary },
    { k: t.order.shippingMethod, v: order.shippingMethodTitle },
    { k: t.order.paymentMethod, v: order.paymentMethodTitle },
  ];

  return (
    <>
      {order.isDemo ? (
        <div role="status" className="bg-sand">
          <p className="container-skos flex items-start gap-3 py-3.5 text-[13px] leading-normal font-medium">
            <Info className="mt-0.5 size-[18px] shrink-0" aria-hidden />
            {t.order.demoBanner}
          </p>
        </div>
      ) : null}
      <div className="container-skos grid items-start gap-10 py-12 xl:grid-cols-12 xl:gap-6 xl:py-20" data-testid="order-success">
        <div className="flex flex-col gap-6 xl:col-span-5">
          <span className="flex size-14 items-center justify-center bg-accent text-bg">
            <Check className="size-7" strokeWidth={2} aria-hidden />
          </span>
          <h1 className="text-[40px] leading-[1.02] font-medium tracking-[-0.045em] md:text-[56px]">
            <span className="block">{title[0]}</span>
            <span className="block">
              {title[1]} {order.isDemo ? <span className="text-grey">{t.order.demoTag}</span> : null}
            </span>
          </h1>
          <p className="max-w-[480px] text-[15px] leading-relaxed text-grey md:text-[17px]">
            {f(order.isDemo ? t.order.textDemo : t.order.text, { number: order.number })}
          </p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button asChild className="min-w-64">
              <Link href={href(ROUTES.catalog)}>
                {t.common.continueShopping}
                <ArrowRight className="size-[18px]" aria-hidden />
              </Link>
            </Button>
            <Button asChild variant="secondary" align="start">
              <Link href={href(ROUTES.home)}>{t.nav.home}</Link>
            </Button>
          </div>
        </div>
        <section className="flex flex-col xl:col-span-6 xl:col-start-7" aria-labelledby="order-details">
          <h2 id="order-details" className="kicker border-b-2 border-divider pb-3 text-accent">
            {t.order.details} · <span data-testid="order-number">{order.number}</span>
          </h2>
          <dl>
            {facts.map((fact) => (
              <div key={fact.k} className="grid gap-x-3 gap-y-1 border-b border-line py-3.5 text-sm leading-normal md:grid-cols-[160px_1fr]">
                <dt className="text-grey">{fact.k}</dt>
                <dd>{fact.v}</dd>
              </div>
            ))}
          </dl>
          <ul className="flex flex-col gap-3 border-b border-line py-[18px]">
            {order.items.map((item) => (
              <li key={item.variantId} className="grid grid-cols-[1fr_auto] items-center gap-3.5 text-[13px]">
                <span className="flex flex-col">
                  <span className="font-medium">{item.name}</span>
                  <span className="text-grey">
                    {item.colorName} · {item.sizeLabel} · ×{item.quantity}
                  </span>
                </span>
                <span className="font-semibold tabular">{formatMoney(item.lineTotal)}</span>
              </li>
            ))}
          </ul>
          <div className="flex justify-between pt-4 text-sm">
            <span className="text-grey">{t.order.subtotal}</span>
            <span className="tabular">{formatMoney(order.subtotal)}</span>
          </div>
          <div className="flex justify-between pt-2 text-sm">
            <span className="text-grey">{t.order.shipping}</span>
            <span>{order.shipping ? formatMoney(order.shipping) : t.order.shippingLater}</span>
          </div>
          <div className="flex items-baseline justify-between pt-4">
            <span className="text-base font-semibold">{t.order.total}</span>
            <span className="text-2xl font-bold tabular">{formatMoney(order.total)}</span>
          </div>
        </section>
      </div>
    </>
  );
}

function StateView({ icon, title, text, children }: { icon: React.ReactNode; title: string; text: string; children: React.ReactNode }) {
  return (
    <div className="container-skos flex max-w-[680px] flex-col items-start gap-5 py-20 md:py-28">
      {icon}
      <h1 className="text-[36px] leading-tight font-medium tracking-[-0.04em] md:text-5xl">{title}</h1>
      <p className="text-[15px] leading-relaxed text-grey">{text}</p>
      {children}
    </div>
  );
}
