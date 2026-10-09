"use client";

import { useEffect } from "react";
import Link from "next/link";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { AlertCircle, ArrowRight, Heart, RefreshCw } from "lucide-react";
import { useI18n } from "@/i18n/client";
import { useMarket } from "@/features/market/market-context";
import { storefrontApi } from "@/lib/api-client";
import { useFavoritesStore } from "@/stores/favorites-store";
import { ROUTES } from "@/config/navigation";
import { ProductCard, ProductCardSkeleton } from "@/components/product/product-card";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/misc";

/** Избранное: в localStorage только ID, данные товаров — актуальные из ProductRepository. */
export function FavoritesView() {
  const { t, p, href, locale } = useI18n();
  const { market } = useMarket();
  const hydrated = useFavoritesStore((s) => s.hydrated);
  const ids = useFavoritesStore((s) => s.ids);
  const prune = useFavoritesStore((s) => s.prune);
  const clear = useFavoritesStore((s) => s.clear);

  const query = useQuery({
    // Пока грузится новый список, показываем предыдущий (без мигания скелетона).
    queryKey: ["favorites", locale, market.code, [...ids].sort()],
    queryFn: ({ signal }) => storefrontApi.productsByIds(ids, locale, signal),
    enabled: hydrated && ids.length > 0,
    placeholderData: keepPreviousData,
  });

  // Товары, которых больше нет в каталоге, убираем из избранного.
  useEffect(() => {
    if (query.data && !query.isFetching && !query.isPlaceholderData) prune(query.data.map((p) => p.id));
  }, [query.data, query.isFetching, query.isPlaceholderData, prune]);

  if (!hydrated || (ids.length > 0 && query.isPending)) {
    return (
      <div className="grid grid-cols-2 gap-x-2 gap-y-7 md:grid-cols-3 md:gap-x-4 xl:grid-cols-4 xl:gap-6" aria-busy="true">
        {Array.from({ length: Math.max(2, Math.min(ids.length, 8)) }, (_, i) => (
          <ProductCardSkeleton key={i} />
        ))}
      </div>
    );
  }

  if (ids.length === 0) {
    return (
      <div className="flex max-w-[560px] animate-rise flex-col items-start gap-[18px] border-t-2 border-divider pt-10">
        <Heart className="size-9" strokeWidth={1.25} aria-hidden />
        <h2 className="text-[26px] leading-tight font-medium tracking-tight md:text-[32px]">{t.favorites.emptyTitle}</h2>
        <p className="text-[15px] leading-relaxed text-grey">{t.favorites.emptyText}</p>
        <Button asChild className="min-w-60">
          <Link href={href(ROUTES.catalog)}>
            {t.common.toCatalog}
            <ArrowRight className="size-[18px]" aria-hidden />
          </Link>
        </Button>
      </div>
    );
  }

  if (query.isError) {
    return (
      <Notice tone="error" role="alert" icon={<AlertCircle />}>
        <span className="flex flex-wrap items-center gap-3">
          {t.errors.genericText}
          <button type="button" onClick={() => void query.refetch()} className="inline-flex items-center gap-1.5 underline underline-offset-4">
            <RefreshCw className="size-3.5" aria-hidden />
            {t.common.retry}
          </button>
        </span>
      </Notice>
    );
  }

  const products = (query.data ?? []).filter((product) => ids.includes(product.id));
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-t-2 border-divider pt-4">
        <span className="text-sm text-grey">{p(products.length, t.favorites.count)}</span>
        <button type="button" onClick={clear} className="min-h-11 text-[13px] font-semibold underline underline-offset-4">
          {t.favorites.clear}
        </button>
      </div>
      <div className="grid grid-cols-2 gap-x-2 gap-y-7 md:grid-cols-3 md:gap-x-4 xl:grid-cols-4 xl:gap-6">
        {products.map((product) => (
          <ProductCard key={product.id} product={product} />
        ))}
      </div>
    </div>
  );
}
