import Image from "next/image";
import Link from "next/link";
import type { Metadata } from "next";
import { ArrowRight, ArrowUpRight } from "lucide-react";
import { getI18n, resolveLocale } from "@/i18n/server";
import { getRepositories } from "@/infrastructure/container";
import { getRequestContext } from "@/lib/server/request-context";
import { pageMetadata } from "@/lib/seo";
import { ROUTES } from "@/config/navigation";
import { homeContent } from "@/content/home";
import { Button } from "@/components/ui/button";
import { Kicker } from "@/components/ui/misc";
import { NewArrivals } from "@/components/home/new-arrivals";
import { ProductCarousel } from "@/components/home/product-carousel";
import { ProductCard } from "@/components/product/product-card";
import { getBackendHome } from "@/infrastructure/api/home-content";
import { ManagedHome } from "@/components/home/managed-home";

type Props = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = resolveLocale((await params).locale);
  const { t } = getI18n(locale);
  return {
    ...pageMetadata({
      locale,
      path: "/",
      title: t.meta.defaultTitle,
      description: t.meta.defaultDescription,
      images: [{ url: homeContent.hero.src, width: homeContent.hero.width, height: homeContent.hero.height }],
    }),
    title: { absolute: t.meta.defaultTitle },
  };
}

export default async function HomePage({ params }: Props) {
  const locale = resolveLocale((await params).locale);
  const i18n = getI18n(locale);
  const { t, p, href } = i18n;
  const ctx = await getRequestContext(locale);
  const managed = await getBackendHome(ctx);
  if (managed) return <ManagedHome home={managed} locale={locale} />;
  const repos = getRepositories();

  // Параллельные запросы — без каскада ожиданий.
  const [categories, newProducts, popular, recommended] = await Promise.all([
    repos.categories.list(ctx),
    repos.products.getCollection("new", ctx, 12),
    repos.products.getCollection("popular", ctx, 10),
    repos.products.getCollection("recommended", ctx, 4),
  ]);
  const totalProducts = categories.reduce((acc, c) => acc + c.productCount, 0);

  return (
    <>
      {/* Hero */}
      <section className="flex flex-col-reverse border-b-2 border-divider xl:grid xl:h-[min(820px,calc(100dvh-76px))] xl:min-h-[640px] xl:grid-cols-12 xl:gap-x-6 xl:pl-12">
        <div className="flex flex-col justify-between gap-10 px-4 pt-7 pb-10 md:px-8 md:pt-14 xl:col-span-6 xl:px-0 xl:pt-[72px] xl:pr-6">
          <div className="flex flex-col gap-6 xl:gap-9">
            <Kicker>{t.home.kicker}</Kicker>
            <h1 className="-ml-[0.04em] text-display font-medium">
              {t.home.heroTitle.map((line, i) => (
                <span key={line} className={i === t.home.heroTitle.length - 1 ? "block text-accent" : "block"}>
                  {line}
                </span>
              ))}
            </h1>
            <p className="max-w-[420px] text-[15px] leading-relaxed text-grey md:text-[17px]">{t.home.heroSub}</p>
            <div className="flex flex-col gap-2 sm:flex-row sm:gap-3">
              <Button asChild size="md" className="sm:min-w-64">
                <Link href={href(ROUTES.catalog)}>
                  {t.home.heroCta}
                  <ArrowRight className="size-[18px]" aria-hidden />
                </Link>
              </Button>
              <Button asChild variant="secondary" align="start">
                <Link href={href(ROUTES.newArrivals)}>{t.nav.new}</Link>
              </Button>
            </div>
          </div>
          <ul className="grid grid-cols-2 gap-4 border-t-2 border-divider pt-4 sm:grid-cols-4">
            {t.home.uses.map((use, i) => (
              <li key={use} className="flex flex-col gap-1">
                <span className="text-[11px] font-bold text-grey">0{i + 1}</span>
                <span className="text-sm font-semibold">{use}</span>
              </li>
            ))}
          </ul>
        </div>
        <div className="relative h-[500px] bg-photo md:h-[640px] xl:col-span-6 xl:h-auto">
          <Image
            src={homeContent.hero.src}
            alt={t.home.heroImageAlt}
            fill
            preload
            sizes="(min-width: 1280px) 50vw, 100vw"
            className="object-cover object-top"
          />
        </div>
      </section>

      {/* Категории */}
      <section aria-labelledby="home-categories" className="container-skos pt-7 pb-14 md:pt-8 md:pb-[72px] xl:pb-[104px]">
        <div className="mb-5 flex items-end justify-between gap-4 md:mb-7 xl:mb-10">
          <div className="flex flex-col gap-3">
            <Kicker>{t.home.categoriesKicker}</Kicker>
            <h2 id="home-categories" className="text-[30px] leading-[1.05] font-medium tracking-[-0.03em] md:text-4xl xl:text-[44px]">
              {t.home.categoriesTitle}
            </h2>
          </div>
          <Link href={href(ROUTES.catalog)} className="flex items-center gap-2 border-b-2 border-ink py-2 text-sm font-semibold whitespace-nowrap">
            {t.common.allCatalog}
            <ArrowRight className="size-4" aria-hidden />
          </Link>
        </div>
        <ul className="grid grid-cols-2 gap-x-2 gap-y-5 md:grid-cols-4 md:gap-x-4 md:gap-y-7 xl:gap-x-6 xl:gap-y-10">
          {categories.map((category) => (
            <li key={category.id}>
              <Link href={href(ROUTES.category(category.slug))} className="group flex flex-col gap-3">
                <div className="relative aspect-[3/4] overflow-hidden" style={{ backgroundColor: category.tone }}>
                  {category.image ? (
                    <Image
                      src={category.image.url}
                      alt=""
                      fill
                      sizes="(min-width: 768px) 25vw, 50vw"
                      className="object-cover transition-transform duration-700 ease-skos group-hover:scale-[1.04]"
                    />
                  ) : null}
                </div>
                <div className="flex items-center justify-between gap-2 border-b border-line pb-2.5 transition-colors group-hover:border-ink">
                  <span className="text-sm leading-tight font-semibold xl:text-lg xl:font-medium">{category.name}</span>
                  <span className="flex items-center gap-2 text-xs whitespace-nowrap text-grey">
                    <span className="hidden xl:inline">{p(category.productCount, t.common.models)}</span>
                    <ArrowRight className="size-4 text-ink transition-transform group-hover:translate-x-1" aria-hidden />
                  </span>
                </div>
              </Link>
            </li>
          ))}
          <li>
            <Link
              href={href(ROUTES.catalog)}
              className="flex aspect-[3/4] flex-col justify-between bg-accent p-4 text-bg hover:bg-accent-600 xl:p-7"
            >
              <ArrowUpRight className="size-8" strokeWidth={1.25} aria-hidden />
              <span className="flex flex-col gap-1.5">
                <span className="text-lg leading-tight font-medium tracking-tight xl:text-[30px]">{t.common.allCatalog}</span>
                <span className="text-xs text-bg/80">{p(totalProducts, t.common.models)}</span>
              </span>
            </Link>
          </li>
        </ul>
      </section>

      <NewArrivals products={newProducts} />

      <ProductCarousel id="home-popular" products={popular} kicker={t.home.popularKicker} title={t.home.popularTitle} />

      {/* Баннер */}
      <section className="relative flex flex-col md:block md:h-[600px] xl:h-[720px]">
        <div className="relative h-[440px] bg-photo md:absolute md:inset-0 md:h-auto">
          <Image src={homeContent.banner.src} alt={t.home.bannerImageAlt} fill sizes="100vw" className="object-cover" />
        </div>
        <div className="relative flex flex-col gap-6 bg-accent px-4 pt-8 pb-9 text-bg md:absolute md:bottom-0 md:left-8 md:w-[400px] md:gap-7 md:px-8 md:py-9 xl:left-12 xl:w-[566px] xl:px-12 xl:pt-12 xl:pb-11">
          <span className="kicker text-sand">{t.home.bannerKicker}</span>
          <h2 className="text-[40px] leading-none font-medium tracking-[-0.04em] md:text-[46px] xl:text-[60px]">
            {t.home.bannerTitle.map((line) => (
              <span key={line} className="block">
                {line}
              </span>
            ))}
          </h2>
          <Button asChild variant="inverse" className="max-w-[280px]">
            <Link href={href(ROUTES.catalog)}>
              {t.home.bannerCta}
              <ArrowRight className="size-[18px]" aria-hidden />
            </Link>
          </Button>
        </div>
      </section>

      {/* Рекомендации SKOS */}
      <section aria-labelledby="home-recommended" className="container-skos pt-14 pb-4 md:pt-[72px] xl:pt-[104px]">
        <div className="mb-7 flex flex-col gap-3 border-t-2 border-divider pt-7">
          <Kicker>{t.home.recommendedKicker}</Kicker>
          <h2 id="home-recommended" className="text-[30px] leading-[1.05] font-medium tracking-[-0.03em] md:text-4xl xl:text-[44px]">
            {t.home.recommendedTitle}
          </h2>
        </div>
        <div className="grid grid-cols-2 gap-x-2 gap-y-7 md:gap-x-4 xl:grid-cols-4 xl:gap-6">
          {recommended.map((product) => (
            <ProductCard key={product.id} product={product} />
          ))}
        </div>
      </section>

      {/* О бренде */}
      <section id="about" aria-labelledby="home-about" className="container-skos grid gap-8 py-14 md:py-[72px] xl:grid-cols-12 xl:gap-x-6 xl:py-28">
        <div className="relative aspect-[4/5] bg-[#ded7c9] md:aspect-[16/10] xl:col-span-5 xl:aspect-[4/5]">
          <Image src={homeContent.about.src} alt={t.home.aboutImageAlt} fill sizes="(min-width: 1280px) 40vw, 100vw" className="object-cover" />
        </div>
        <div className="flex flex-col justify-between gap-10 xl:col-span-6 xl:col-start-7">
          <div className="flex flex-col gap-6">
            <Kicker>{t.home.aboutKicker}</Kicker>
            <h2 id="home-about" className="max-w-[560px] text-[34px] leading-[1.02] font-medium tracking-[-0.04em] md:text-[44px] xl:text-[56px]">
              {t.home.aboutTitle}
            </h2>
            <div className="grid gap-5 text-[15px] leading-[1.65] text-grey md:grid-cols-2">
              <p>{t.home.aboutP1}</p>
              <p>{t.home.aboutP2}</p>
            </div>
            <Link href={href(ROUTES.about)} className="flex items-center gap-2 self-start border-b-2 border-ink py-2 text-sm font-semibold">
              {t.home.aboutCta}
              <ArrowRight className="size-4" aria-hidden />
            </Link>
          </div>
          <ul className="grid gap-x-6 md:grid-cols-2">
            {t.home.principles.map((item, i) => (
              <li key={item.title} className="flex flex-col gap-1.5 border-t-2 border-divider pt-[18px] pb-[22px]">
                <span className="text-[11px] font-bold text-grey">0{i + 1}</span>
                <span className="text-lg font-semibold tracking-tight">{item.title}</span>
                <span className="text-sm leading-normal text-grey">{item.text}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>
    </>
  );
}
