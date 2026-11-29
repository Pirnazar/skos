import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { Minus, Plus, RotateCcw, Truck } from "lucide-react";
import type { Locale } from "@/domain/models/common";
import type { Product } from "@/domain/models/product";
import { toDecimalString } from "@/domain/models/money";
import { getI18n, resolveLocale } from "@/i18n/server";
import { getRepositories } from "@/infrastructure/container";
import { getRequestContext } from "@/lib/server/request-context";
import { absoluteUrl, jsonLd, pageMetadata } from "@/lib/seo";
import { isMockMode } from "@/config/server-env";
import { ROUTES } from "@/config/navigation";
import { localePath } from "@/i18n/config";
import { Breadcrumbs } from "@/components/common/breadcrumbs";
import { Badge } from "@/components/ui/misc";
import { ProductGallery } from "@/components/product/product-gallery";
import { ProductPurchase } from "@/components/product/product-purchase";
import { ProductCard } from "@/components/product/product-card";
import { roleFor } from "@/domain/services/outfit";

type Props = {
  params: Promise<{ locale: string; slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

/** Один запрос товара на рендер: метаданные и страница используют общий результат. */
const loadProduct = cache(async (locale: Locale, slug: string) => {
  const ctx = await getRequestContext(locale);
  return getRepositories().products.getBySlug(slug, ctx);
});

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { locale: raw, slug } = await params;
  const locale = resolveLocale(raw);
  const product = await loadProduct(locale, slug);
  const { t, f } = getI18n(locale);
  if (!product) return { title: t.errors.productNotFoundTitle, robots: { index: false } };
  return pageMetadata({
    locale,
    path: ROUTES.product(product.slug),
    title: product.name,
    description: (product.description || f(t.meta.productDescription, { name: product.name, category: product.category.name })).slice(0, 160),
    images: product.images.slice(0, 1).map((img) => ({ url: img.url, width: img.width, height: img.height, alt: img.alt })),
  });
}

/** Structured data только из реальных полей: без рейтингов и отзывов; цены/наличие — только вне mock-режима. */
function productJsonLd(product: Product, locale: Locale, includeOffers: boolean) {
  const url = absoluteUrl(localePath(locale, ROUTES.product(product.slug)));
  const purchasable = product.variants.filter((v) => v.price !== null);
  return {
    "@context": "https://schema.org",
    "@type": "Product",
    name: product.name,
    sku: product.sku,
    description: product.description,
    category: product.category.name,
    brand: { "@type": "Brand", name: "SKOS" },
    image: product.images.map((img) => absoluteUrl(img.url)),
    url,
    ...(includeOffers && purchasable.length > 0
      ? {
          offers: purchasable.map((v) => ({
            "@type": "Offer",
            sku: v.sku,
            price: toDecimalString(v.price!),
            priceCurrency: v.price!.currency,
            availability: v.inventory.available > 0 ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
            url,
          })),
        }
      : {}),
  };
}

export default async function ProductPage({ params, searchParams }: Props) {
  const { locale: raw, slug } = await params;
  const locale = resolveLocale(raw);
  const product = await loadProduct(locale, slug);
  if (!product) notFound();

  const sp = await searchParams;
  const colorParam = typeof sp.color === "string" ? sp.color : null;
  const { t, href } = getI18n(locale);
  const ctx = await getRequestContext(locale);
  const [related, wardrobeSettings] = await Promise.all([
    getRepositories().products.getRelated(product.id, ctx, 4).catch(() => []),
    getRepositories().wardrobe.getSettings(ctx).catch(() => null),
  ]);
  const inWardrobe = !!wardrobeSettings && roleFor(wardrobeSettings, product.type.id, product.category.slug) !== null;
  const wildberriesArticle = /^WB-(\d+)$/.exec(product.sku)?.[1];

  const sections = [
    { title: t.product.description, content: <p className="whitespace-pre-line">{product.description}</p>, open: true },
    {
      title: t.product.specs,
      content: (
        <dl className="flex flex-col">
          {product.specs.map((spec) => (
            <div key={spec.label} className="grid grid-cols-[140px_1fr] gap-3 border-b border-line py-1.5 text-[13px]">
              <dt className="text-grey">{spec.label}</dt>
              <dd className="text-ink">{spec.value}</dd>
            </div>
          ))}
        </dl>
      ),
    },
    {
      title: t.product.materialCare,
      content: (
        <dl className="flex flex-col">
          {[
            { label: t.product.composition, value: product.composition },
            { label: t.product.care, value: product.care },
          ]
            .filter((row) => row.value)
            .map((row) => (
              <div key={row.label} className="grid grid-cols-[140px_1fr] gap-3 border-b border-line py-1.5 text-[13px]">
                <dt className="text-grey">{row.label}</dt>
                <dd className="text-ink">{row.value}</dd>
              </div>
            ))}
        </dl>
      ),
    },
    {
      title: t.product.deliveryReturns,
      content: (
        <div className="flex flex-col gap-3">
          <p>{t.product.shippingInfo}</p>
          <div className="flex flex-wrap gap-x-5 gap-y-1">
            <Link href={href(ROUTES.delivery)} className="inline-flex min-h-11 items-center font-semibold text-ink underline underline-offset-4">
              {t.product.readDelivery}
            </Link>
            <Link href={href(ROUTES.returns)} className="inline-flex min-h-11 items-center font-semibold text-ink underline underline-offset-4">
              {t.product.readReturns}
            </Link>
          </div>
        </div>
      ),
    },
  ];

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(productJsonLd(product, locale, !isMockMode())) }} />
      <div className="container-skos pt-3 xl:pt-5">
        <Breadcrumbs
          label={t.nav.breadcrumbs}
          hideCurrentOnMobile
          items={[
            { label: t.nav.home, href: href(ROUTES.home) },
            { label: t.nav.catalog, href: href(ROUTES.catalog) },
            { label: product.category.name, href: href(ROUTES.category(product.category.slug)) },
            { label: product.name },
          ]}
        />
      </div>

      <div className="grid items-start gap-6 pt-3 pb-14 xl:container-skos xl:grid-cols-12 xl:pt-6 xl:pb-24">
        <div className="xl:col-span-7">
          <ProductGallery images={product.images} tone={product.tone} name={product.name} />
        </div>
        <div className="flex flex-col gap-6 px-4 md:px-8 xl:sticky xl:top-24 xl:col-span-4 xl:col-start-9 xl:px-0">
          <div className="flex flex-col gap-3">
            <div className="flex items-center gap-3">
              {product.isNew ? <Badge tone="dark">{t.common.new}</Badge> : null}
              <span className="text-xs text-grey">
                {t.product.article} {product.sku}
              </span>
            </div>
            <h1 className="text-2xl leading-[1.15] font-medium tracking-[-0.03em] md:text-3xl xl:text-[34px]">{product.name}</h1>
          </div>

          <ProductPurchase product={product} initialColor={colorParam} wardrobe={inWardrobe} />
          {wildberriesArticle ? (
            <a
              href={`https://www.wildberries.ru/catalog/${wildberriesArticle}/detail.aspx`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-12 items-center justify-center border border-ink px-5 text-sm font-semibold transition-colors hover:bg-tint"
            >
              {t.product.onWildberries}
            </a>
          ) : null}

          <div className="flex flex-col gap-3 bg-surface px-5 py-[18px] text-[13px] leading-normal">
            <p className="flex items-start gap-3">
              <Truck className="mt-0.5 size-[18px] shrink-0" aria-hidden />
              <span>
                <b>{t.product.deliveryTitle}</b> <span className="text-grey">{t.product.deliveryText}</span>
              </span>
            </p>
            <p className="flex items-start gap-3">
              <RotateCcw className="mt-0.5 size-[18px] shrink-0" aria-hidden />
              <span>
                <b>{t.product.returnsTitle}</b> <span className="text-grey">{t.product.returnsText}</span>
              </span>
            </p>
          </div>

          <div className="border-b border-line">
            {sections.map((section) => (
              <details key={section.title} open={section.open} className="group border-t border-line">
                <summary className="flex h-[58px] list-none items-center justify-between text-[15px] font-semibold">
                  {section.title}
                  <Plus className="size-[18px] group-open:hidden" aria-hidden />
                  <Minus className="hidden size-[18px] group-open:block" aria-hidden />
                </summary>
                <div className="pb-5 text-sm leading-relaxed text-grey">{section.content}</div>
              </details>
            ))}
          </div>
        </div>
      </div>

      {related.length > 0 ? (
        <section aria-labelledby="related" className="container-skos pb-14 xl:pb-[104px]">
          <div className="mb-7 border-t-2 border-divider pt-7">
            <h2 id="related" className="text-[26px] leading-[1.05] font-medium tracking-[-0.03em] md:text-[32px] xl:text-[40px]">
              {t.product.related}
            </h2>
          </div>
          <div className="grid grid-cols-2 gap-x-2 gap-y-8 md:gap-x-4 xl:grid-cols-4">
            {related.map((item) => (
              <ProductCard key={item.id} product={item} />
            ))}
          </div>
        </section>
      ) : null}
      {/* Место под закреплённую мобильную панель покупки — она не перекрывает контент */}
      <div aria-hidden className="h-24 xl:hidden" />
    </>
  );
}
