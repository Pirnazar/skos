import type { Metadata } from "next";
import Link from "next/link";
import { getI18n, resolveLocale } from "@/i18n/server";
import { getRepositories } from "@/infrastructure/container";
import { getRequestContext } from "@/lib/server/request-context";
import { pageMetadata } from "@/lib/seo";
import { MARKETS } from "@/config/markets";
import { ROUTES } from "@/config/navigation";
import { catalogHref, parseCatalogQuery, queryToUrlState, type SearchParamsInput } from "@/features/catalog/url-state";
import { CatalogView } from "@/components/catalog/catalog-view";
import { Breadcrumbs } from "@/components/common/breadcrumbs";
import { cn } from "@/lib/utils";

type Props = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

function singleCategory(params: SearchParamsInput): string | null {
  const raw = (params as Record<string, string | string[] | undefined>).category;
  const value = Array.isArray(raw) ? raw[0] : raw;
  return value && !value.includes(",") ? value : null;
}

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const locale = resolveLocale((await params).locale);
  const sp = await searchParams;
  const { t } = getI18n(locale);
  const category = singleCategory(sp);
  const keys = Object.keys(sp).filter((k) => sp[k] !== undefined);
  // Индексируем каталог и страницы категорий; комбинации фильтров — noindex, follow.
  const indexable = keys.length === 0 || (keys.length === 1 && category !== null);
  let title = t.meta.catalogTitle;
  if (category) {
    const ctx = await getRequestContext(locale);
    const categories = await getRepositories().categories.list(ctx).catch(() => []);
    title = categories.find((c) => c.slug === category)?.name ?? title;
  }
  return pageMetadata({
    locale,
    path: category ? `${ROUTES.catalog}?category=${category}` : ROUTES.catalog,
    title,
    description: t.meta.catalogDescription,
    noIndex: !indexable,
  });
}

export default async function CatalogPage({ params, searchParams }: Props) {
  const locale = resolveLocale((await params).locale);
  const sp = await searchParams;
  const { t, f, p, href } = getI18n(locale);
  const ctx = await getRequestContext(locale);
  const currency = MARKETS[ctx.market].currency;
  const query = parseCatalogQuery(sp, currency);
  const repos = getRepositories();

  const [result, categories] = await Promise.all([repos.products.list(query, ctx), repos.categories.list(ctx)]);
  const activeCategory = query.categories.length === 1 ? categories.find((c) => c.slug === query.categories[0]) : undefined;
  const title = query.q
    ? f(t.catalog.searchTitle, { q: query.q })
    : activeCategory?.name ?? (query.onlyNew ? t.catalog.newTitle : t.catalog.title);
  const state = queryToUrlState(query, currency);
  const catalogPath = href(ROUTES.catalog);

  return (
    <>
      <div className="container-skos pt-3 xl:pt-5">
        <Breadcrumbs
          label={t.nav.breadcrumbs}
          items={[
            { label: t.nav.home, href: href(ROUTES.home) },
            ...(title !== t.catalog.title ? [{ label: t.nav.catalog, href: catalogPath }] : []),
            { label: title },
          ]}
        />
        <div className="mt-3 flex flex-wrap items-end justify-between gap-4 xl:mt-4">
          <h1 className="text-[40px] leading-none font-medium tracking-[-0.04em] md:text-5xl xl:text-[64px]">{title}</h1>
          <span className="pb-1 text-[13px] whitespace-nowrap text-grey" data-testid="catalog-count">
            {p(result.total, t.catalog.found)}
          </span>
        </div>
        <nav aria-label={t.nav.categories} className="-mx-4 mt-5 overflow-x-auto px-4 scrollbar-none md:mx-0 md:px-0">
          <ul className="flex gap-1.5 md:flex-wrap">
            {[{ slug: null, name: t.common.all }, ...categories].map((category) => {
              const on = category.slug === null ? query.categories.length === 0 : query.categories.length === 1 && query.categories[0] === category.slug;
              const next = catalogHref(catalogPath, { ...state, categories: category.slug ? [category.slug] : [], page: 1 });
              return (
                <li key={category.slug ?? "all"} className="flex-none">
                  <Link
                    href={next}
                    scroll={false}
                    aria-current={on ? "page" : undefined}
                    className={cn(
                      "flex h-10 items-center border px-3.5 text-sm font-medium transition-colors",
                      on ? "border-ink bg-ink text-bg" : "border-line hover:border-ink",
                    )}
                  >
                    {category.name}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
      </div>
      <CatalogView result={result} state={state} currency={currency} />
    </>
  );
}
