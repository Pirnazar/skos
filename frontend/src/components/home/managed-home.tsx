import Image from "next/image";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { getI18n } from "@/i18n/server";
import type { Locale } from "@/domain/models/common";
import type { StorefrontHome } from "@/infrastructure/api/home-content";
import {
  mapCategory,
  mapProductSummary,
} from "@/infrastructure/mappers/catalog";
import { ProductCarousel } from "./product-carousel";
import { Button } from "@/components/ui/button";
import { Kicker } from "@/components/ui/misc";

function contentLink(value: unknown, locale: Locale): string {
  const path = typeof value === "string" ? value.trim() : "/catalog";
  if (/^https?:\/\//i.test(path)) return path;
  if (!path.startsWith("/") || path.startsWith("//") || path.includes("\\"))
    return `/${locale}/catalog`;
  if (/^\/(ru|tk)(\/|\?|$)/.test(path)) return path;
  return getI18n(locale).href(path);
}

export function ManagedHome({
  home,
  locale,
}: {
  home: StorefrontHome;
  locale: Locale;
}) {
  const { t, href } = getI18n(locale);
  const hasHeroBlock = home.blocks.some((block) => block.type === "hero");
  const hero =
    !hasHeroBlock && home.hero
      ? {
          ...home.hero,
          type: "hero" as const,
          settings: {
            ctaLabel: home.hero.ctaLabel,
            linkUrl: home.hero.linkUrl,
          },
          products: null,
          categories: null,
        }
      : null;
  const promos = home.banners
    .filter((banner) => banner.placement === "home_promo")
    .map((banner) => ({
      ...banner,
      type: "promo" as const,
      settings: { ctaLabel: banner.ctaLabel, linkUrl: banner.linkUrl },
      products: null,
      categories: null,
    }));
  const blocks: StorefrontHome["blocks"] = [
    ...(hero ? [hero] : []),
    ...home.blocks,
    ...promos,
  ];
  return (
    <>
      {blocks.map((block) => {
        if (
          block.type === "product_carousel" ||
          block.type === "featured_collection"
        )
          return (
            <div key={block.id} className="pt-10">
              <ProductCarousel
                id={`home-${block.id}`}
                title={block.title}
                kicker={block.subtitle || t.home.kicker}
                products={(block.products ?? []).map(mapProductSummary)}
              />
            </div>
          );
        if (block.type === "categories")
          return (
            <section
              key={block.id}
              className="container-skos py-10 md:py-16"
              aria-labelledby={`home-${block.id}`}
            >
              <div className="mb-8 flex items-end justify-between gap-4">
                <div>
                  <Kicker>{block.subtitle || t.home.categoriesKicker}</Kicker>
                  <h2
                    id={`home-${block.id}`}
                    className="mt-3 text-3xl font-medium tracking-tight md:text-[44px]"
                  >
                    {block.title}
                  </h2>
                </div>
                <Link
                  className="flex items-center gap-2 border-b-2 border-ink py-2 text-sm font-semibold"
                  href={href("/catalog")}
                >
                  {t.common.allCatalog}
                  <ArrowRight size={16} />
                </Link>
              </div>
              <ul className="grid grid-cols-2 gap-4 md:grid-cols-4">
                {(block.categories ?? []).map(mapCategory).map((category) => (
                  <li key={category.id}>
                    <Link
                      href={href(
                        `/catalog?category=${encodeURIComponent(category.slug)}`,
                      )}
                    >
                      <div
                        className="relative mb-3 aspect-[3/4]"
                        style={{ background: category.tone }}
                      >
                        {category.image && (
                          <Image
                            src={category.image.url}
                            alt={category.image.alt || category.name}
                            fill
                            sizes="(min-width:768px) 25vw, 50vw"
                            className="object-cover"
                          />
                        )}
                      </div>
                      <strong className="text-sm font-semibold">
                        {category.name}
                      </strong>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          );
        const isHero = block.type === "hero",
          isPromo = block.type === "promo";
        return (
          <section
            key={block.id}
            aria-labelledby={`home-${block.id}`}
            className={`${isPromo ? "bg-accent text-bg" : "bg-bg"} border-b-2 border-divider ${block.image ? "grid md:grid-cols-2" : "container-skos"}`}
          >
            <div
              className={`flex flex-col justify-center gap-6 px-4 py-12 md:px-8 md:py-20 xl:px-12 ${isHero ? "min-h-[360px]" : ""}`}
            >
              <Kicker className={isPromo ? "text-bg" : undefined}>
                {String(block.settings.kicker || home.brand.name)}
              </Kicker>
              {isHero ? (
                <h1
                  id={`home-${block.id}`}
                  className="text-display font-medium"
                >
                  {block.title}
                </h1>
              ) : (
                <h2
                  id={`home-${block.id}`}
                  className="text-3xl font-medium tracking-tight md:text-[44px]"
                >
                  {block.title}
                </h2>
              )}
              <p className="max-w-xl whitespace-pre-line text-base leading-relaxed opacity-80">
                {block.subtitle}
              </p>
              {Boolean(block.settings.ctaLabel) && (
                <Button
                  asChild
                  className="self-start"
                  variant={isPromo ? "inverse" : "primary"}
                >
                  <Link href={contentLink(block.settings.linkUrl, locale)}>
                    {String(block.settings.ctaLabel)}
                    <ArrowRight size={18} />
                  </Link>
                </Button>
              )}
            </div>
            {block.image && (
              <div
                className={`relative bg-photo ${isHero ? "min-h-[480px] md:min-h-[640px]" : "min-h-[320px]"}`}
              >
                <Image
                  src={block.image.url}
                  alt={block.image.alt || block.title}
                  fill
                  preload={isHero}
                  sizes="(min-width:768px) 50vw, 100vw"
                  className="object-cover object-top"
                />
              </div>
            )}
          </section>
        );
      })}
    </>
  );
}
