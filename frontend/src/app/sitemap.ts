import type { MetadataRoute } from "next";
import { connection } from "next/server";
import { LOCALES, LOCALE_TAGS, localePath } from "@/i18n/config";
import { getRepositories } from "@/infrastructure/container";
import { publicEnv } from "@/config/public-env";
import { ROUTES } from "@/config/navigation";
import { CONTENT_PAGES } from "@/content/pages";
import { MAX_PAGE_SIZE } from "@/infrastructure/pagination";
import { absoluteUrl } from "@/lib/seo";
import type { CatalogQuery } from "@/domain/models/catalog";

/** Карта сайта: главная, каталог, категории, товары и утверждённые страницы — для каждого языка с hreflang. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  // Read the deployed catalog at request time so the Docker build needs no store credentials.
  await connection();
  const repos = getRepositories();
  const ctx = { locale: "ru" as const, market: publicEnv.defaultMarket };
  const query: CatalogQuery = {
    q: "", categories: [], sizes: [], colors: [], materials: [], priceMin: null, priceMax: null,
    inStock: false, onlyNew: false, sort: "new", page: 1, pageSize: MAX_PAGE_SIZE,
  };
  const [categories, products] = await Promise.all([
    repos.categories.list(ctx).catch(() => []),
    repos.products.list(query, ctx).then((r) => r.items).catch(() => []),
  ]);

  const paths: string[] = [
    ROUTES.home,
    ROUTES.catalog,
    ...categories.map((c) => ROUTES.category(c.slug)),
    ...products.map((p) => ROUTES.product(p.slug)),
    ...(Object.entries(CONTENT_PAGES.ru) as [keyof typeof CONTENT_PAGES.ru, { status: string }][])
      .filter(([, page]) => page.status === "approved")
      .map(([key]) => ROUTES[key]),
  ];

  return paths.flatMap((path) =>
    LOCALES.map((locale) => ({
      url: absoluteUrl(localePath(locale, path)),
      alternates: {
        languages: Object.fromEntries(LOCALES.map((l) => [LOCALE_TAGS[l].hreflang, absoluteUrl(localePath(l, path))])),
      },
    })),
  );
}
