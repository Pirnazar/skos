"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Search, SearchX, X } from "lucide-react";
import { Dialog } from "radix-ui";
import { useI18n } from "@/i18n/client";
import { useMarket } from "@/features/market/market-context";
import { storefrontApi } from "@/lib/api-client";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { ROUTES } from "@/config/navigation";
import { catalogHref } from "@/features/catalog/url-state";
import { ProductImage } from "@/components/product/product-image";
import { Price } from "@/components/product/price";
import { Skeleton } from "@/components/ui/misc";

/** Поиск: панель под шапкой на desktop и полноэкранный диалог на mobile. Enter → каталог с ?q=. */
export function SearchDialog({ trigger }: { trigger: React.ReactNode }) {
  const { t, p, f, href, locale } = useI18n();
  const { market } = useMarket();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const debounced = useDebouncedValue(query.trim(), 250);

  const suggestions = useQuery({
    queryKey: ["search-suggestions", locale, market.code, debounced],
    queryFn: ({ signal }) => storefrontApi.searchSuggestions(debounced, locale, signal),
    enabled: open && debounced.length >= 2,
    staleTime: 60_000,
  });

  const goToCatalog = (q: string) => {
    setOpen(false);
    router.push(catalogHref(href(ROUTES.catalog), { q }));
  };

  const close = () => setOpen(false);
  const data = suggestions.data;

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setQuery("");
      }}
    >
      <Dialog.Trigger asChild>{trigger}</Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[60] bg-ink/30 animate-fade" />
        <Dialog.Content
          className="fixed inset-0 z-[61] flex flex-col overflow-y-auto bg-bg animate-fade xl:inset-x-0 xl:top-0 xl:bottom-auto xl:max-h-[90dvh] xl:border-b-2 xl:border-divider xl:shadow-lg"
          aria-describedby={undefined}
        >
          <Dialog.Title className="sr-only">{t.search.title}</Dialog.Title>
          <form
            role="search"
            onSubmit={(event) => {
              event.preventDefault();
              if (query.trim()) goToCatalog(query.trim());
            }}
            className="container-skos flex items-center gap-3 border-b-2 border-divider py-2 xl:gap-5 xl:pt-7 xl:pb-4"
          >
            <Search className="size-5 shrink-0 xl:size-[26px]" aria-hidden />
            <input
              autoFocus
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              aria-label={t.search.title}
              placeholder={t.search.placeholder}
              enterKeyHint="search"
              maxLength={100}
              className="h-11 min-w-0 flex-1 border-0 bg-transparent text-lg font-medium tracking-tight text-ink outline-none placeholder:text-muted xl:h-14 xl:text-[28px]"
            />
            {query ? (
              <button
                type="button"
                onClick={() => setQuery("")}
                aria-label={t.search.clear}
                className="hidden h-11 items-center px-2 text-[13px] font-semibold text-grey underline underline-offset-4 hover:text-ink sm:flex"
              >
                {t.search.clear}
              </button>
            ) : null}
            <Dialog.Close aria-label={t.a11y.closeSearch} className="-mr-2 flex size-11 shrink-0 items-center justify-center hover:text-accent">
              <X className="size-[22px]" aria-hidden />
            </Dialog.Close>
          </form>

          <div className="container-skos grid gap-8 py-6 xl:grid-cols-12 xl:gap-6 xl:pb-11">
            <div className="flex flex-col gap-3 xl:col-span-3">
              <span className="kicker text-grey">{t.search.popular}</span>
              <div className="flex flex-wrap gap-1.5">
                {t.search.popularList.map((item) => (
                  <button
                    key={item}
                    type="button"
                    onClick={() => goToCatalog(item)}
                    className="h-9 border border-line px-3 text-[13px] font-medium hover:border-ink"
                  >
                    {item}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-3 xl:col-span-9" aria-live="polite" aria-busy={suggestions.isFetching}>
              {debounced.length >= 2 ? (
                <>
                  <span className="kicker text-grey">{t.search.products}</span>
                  {suggestions.isPending ? (
                    <div className="flex flex-col gap-3">
                      {[0, 1, 2].map((i) => (
                        <div key={i} className="flex items-center gap-3">
                          <Skeleton className="h-16 w-12" />
                          <Skeleton className="h-4 w-1/2" />
                        </div>
                      ))}
                    </div>
                  ) : suggestions.isError ? (
                    <p className="text-sm text-error">{t.search.error}</p>
                  ) : data && data.total === 0 ? (
                    <div className="flex items-start gap-3.5 bg-surface p-4">
                      <SearchX className="size-6 shrink-0" aria-hidden strokeWidth={1.5} />
                      <div className="flex flex-col gap-1">
                        <span className="text-[15px] font-semibold">{f(t.search.noneTitle, { q: debounced })}</span>
                        <span className="text-[13px] text-grey">{t.search.noneText}</span>
                      </div>
                    </div>
                  ) : data ? (
                    <>
                      {data.categories.length > 0 ? (
                        <div className="flex flex-wrap gap-1.5">
                          {data.categories.map((c) => (
                            <Link
                              key={c.slug}
                              href={catalogHref(href(ROUTES.catalog), { q: debounced, categories: [c.slug] })}
                              onClick={close}
                              className="h-8 bg-tint px-3 text-[13px] leading-8 font-medium hover:bg-ink hover:text-bg"
                            >
                              {c.name} · {c.count}
                            </Link>
                          ))}
                        </div>
                      ) : null}
                      <ul className="flex flex-col divide-y divide-line border-y border-line">
                        {data.products.map((product) => (
                          <li key={product.id}>
                            <Link
                              href={href(ROUTES.product(product.slug))}
                              onClick={close}
                              className="grid grid-cols-[48px_1fr_auto] items-center gap-3.5 py-2.5 hover:bg-ink/[0.03]"
                            >
                              <ProductImage image={product.images[0]} tone={product.tone} sizes="48px" className="h-16 w-12" />
                              <span className="text-sm font-medium">{product.name}</span>
                              <Price price={product.price} compareAt={product.compareAtPrice} size="sm" showDiscount={false} />
                            </Link>
                          </li>
                        ))}
                      </ul>
                      <button
                        type="button"
                        onClick={() => goToCatalog(debounced)}
                        className="flex h-11 items-center gap-2 self-start border-b-2 border-ink text-sm font-semibold"
                      >
                        {p(data.total, t.search.showAll)}
                        <ArrowRight className="size-4" aria-hidden />
                      </button>
                    </>
                  ) : null}
                </>
              ) : (
                <span className="text-sm text-grey">{t.search.placeholderShort}</span>
              )}
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
