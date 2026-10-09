"use client";

import { useState } from "react";
import { Plus, RefreshCw, Search, SearchX, SlidersHorizontal, X } from "lucide-react";
import { SORT_OPTIONS, type CatalogSort, type ProductListResult } from "@/domain/models/catalog";
import { formatMoney, fromMajorInteger, type CurrencyCode } from "@/domain/models/money";
import { useI18n } from "@/i18n/client";
import type { CatalogUrlState } from "@/features/catalog/url-state";
import { useCatalogNavigation } from "@/features/catalog/use-catalog-navigation";
import { ProductCard } from "@/components/product/product-card";
import { Button } from "@/components/ui/button";
import { SheetContent, SheetRoot } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { FilterPanel } from "./filter-panel";

interface Chip {
  readonly key: string;
  readonly label: string;
  readonly patch: Partial<CatalogUrlState>;
}

function useChips(state: CatalogUrlState, result: ProductListResult, currency: CurrencyCode): Chip[] {
  const { t, f } = useI18n();
  const label = (list: readonly { value: string; label: string }[], value: string) => list.find((o) => o.value === value)?.label ?? value;
  const money = (major: number) => formatMoney(fromMajorInteger(major, currency));
  const chips: Chip[] = [];
  if (state.q) chips.push({ key: "q", label: f(t.catalog.chipSearch, { q: state.q }), patch: { q: "" } });
  const lists = [
    ["categories", result.facets.categories],
    ["sizes", result.facets.sizes],
    ["colors", result.facets.colors],
    ["materials", result.facets.materials],
  ] as const;
  for (const [key, options] of lists) {
    for (const value of state[key] ?? []) {
      chips.push({ key: `${key}:${value}`, label: label(options, value), patch: { [key]: (state[key] ?? []).filter((v) => v !== value) } });
    }
  }
  const { priceMin, priceMax } = state;
  if (priceMin != null || priceMax != null) {
    const text =
      priceMin != null && priceMax != null
        ? f(t.catalog.chipPrice, { from: money(priceMin), to: money(priceMax) })
        : priceMin != null
          ? f(t.catalog.chipPriceFrom, { from: money(priceMin) })
          : f(t.catalog.chipPriceTo, { to: money(priceMax ?? 0) });
    chips.push({ key: "price", label: text, patch: { priceMin: null, priceMax: null } });
  }
  if (state.inStock) chips.push({ key: "stock", label: t.catalog.onlyInStock, patch: { inStock: false } });
  if (state.onlyNew) chips.push({ key: "new", label: t.catalog.onlyNew, patch: { onlyNew: false } });
  return chips;
}

function SortSelect({ value, onChange, className }: { value: CatalogSort; onChange: (sort: CatalogSort) => void; className?: string }) {
  const { t } = useI18n();
  return (
    <label className={cn("flex items-center gap-2 text-[13px]", className)}>
      <span className="text-grey">{t.catalog.sort}:</span>
      <select
        value={value}
        onChange={(event) => onChange(event.target.value as CatalogSort)}
        className="h-10 cursor-pointer border border-line bg-transparent px-2.5 text-[13px] font-medium hover:border-ink"
      >
        {SORT_OPTIONS.map((option) => (
          <option key={option} value={option}>
            {t.catalog.sorts[option]}
          </option>
        ))}
      </select>
    </label>
  );
}

export function CatalogView({
  result,
  state: urlState,
  currency,
}: {
  result: ProductListResult;
  state: CatalogUrlState;
  currency: CurrencyCode;
}) {
  const { t, f, p } = useI18n();
  const { state, navigate, toggleValue, reset, isPending } = useCatalogNavigation(urlState);
  const [sideOpen, setSideOpen] = useState(true);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [search, setSearch] = useState(state.q ?? "");
  // Синхронизация с URL (например, поиск из шапки) — во время рендера, без эффекта.
  const [syncedQ, setSyncedQ] = useState(state.q);
  if (syncedQ !== state.q) {
    setSyncedQ(state.q);
    setSearch(state.q ?? "");
  }
  const chips = useChips(state, result, currency);
  const shown = result.items.length;
  const canLoadMore = shown < result.total;

  const filterPanel = (
    <FilterPanel
      facets={result.facets}
      state={state}
      currency={currency}
      onToggle={toggleValue}
      onChange={(patch) => navigate(patch)}
    />
  );

  return (
    <>
      <form
        role="search"
        className="container-skos mt-5 flex max-w-xl items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          navigate({ q: search.trim() });
        }}
      >
        <label className="relative flex-1">
          <span className="sr-only">{t.catalog.searchLabel}</span>
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-grey" aria-hidden />
          <input
            type="search"
            value={search}
            maxLength={100}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={t.catalog.searchPlaceholder}
            className="h-11 w-full border border-line bg-surface pr-3 pl-9 text-[15px] hover:border-ink/45"
          />
        </label>
        <Button type="submit" variant="secondary" size="sm" align="center" className="h-11">
          {t.search.submit}
        </Button>
      </form>

      {/* Панель инструментов */}
      <div className={cn("relative z-[5] mt-6 border-t-2 border-b border-divider border-b-line", chips.length === 0 && "hidden md:block")}>
        <div className="container-skos flex min-h-[60px] flex-wrap items-center gap-x-6 gap-y-2 py-2">
          <button
            type="button"
            onClick={() => setSideOpen((v) => !v)}
            aria-expanded={sideOpen}
            aria-controls="catalog-filters"
            className="hidden h-11 w-[calc((100%-264px)/4)] min-w-[200px] items-center gap-2.5 text-sm font-semibold hover:text-accent xl:flex"
          >
            <SlidersHorizontal className="size-[18px]" aria-hidden />
            {sideOpen ? t.catalog.hideFilters : t.catalog.showFilters}
          </button>
          <div aria-label={t.catalog.activeFilters} className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto py-1 scrollbar-none xl:flex-wrap">
            {chips.map((chip) => (
              <button
                key={chip.key}
                type="button"
                onClick={() => navigate(chip.patch)}
                aria-label={f(t.catalog.removeFilter, { label: chip.label })}
                className="flex h-8 flex-none animate-drop items-center gap-2 bg-tint pr-2.5 pl-3 text-[13px] font-medium hover:bg-ink hover:text-bg"
              >
                {chip.label}
                <X className="size-3.5" aria-hidden />
              </button>
            ))}
            {chips.length > 0 ? (
              <button type="button" onClick={reset} className="h-8 flex-none px-2 text-[13px] font-semibold underline underline-offset-4">
                {t.catalog.resetAll}
              </button>
            ) : null}
          </div>
          <SortSelect value={state.sort ?? "popular"} onChange={(sort) => navigate({ sort })} className="hidden md:flex" />
        </div>
      </div>

      <div className="container-skos grid items-start gap-x-6 pt-6 pb-14 md:pb-[72px] xl:grid-cols-12 xl:pb-[104px]">
        {sideOpen ? (
          <aside id="catalog-filters" aria-label={t.catalog.filters} className="hidden animate-drop xl:col-span-3 xl:block">
            {filterPanel}
          </aside>
        ) : null}

        <section
          aria-label={t.catalog.title}
          aria-busy={isPending}
          className={cn("flex min-w-0 flex-col gap-10", sideOpen ? "xl:col-span-9" : "xl:col-span-12")}
        >
          <p className="sr-only" aria-live="polite">
            {p(result.total, t.catalog.found)}
          </p>
          {result.total === 0 ? (
            <div className="flex max-w-[560px] animate-rise flex-col items-start gap-[18px] pt-10 pb-6">
              <SearchX className="size-9" strokeWidth={1.25} aria-hidden />
              <h2 className="text-[26px] leading-tight font-medium tracking-tight md:text-[32px]">
                {state.q ? f(t.catalog.searchEmptyTitle, { q: state.q }) : t.catalog.emptyTitle}
              </h2>
              <p className="text-[15px] leading-relaxed text-grey">{state.q ? t.catalog.searchEmptyText : t.catalog.emptyText}</p>
              <Button onClick={reset} className="min-w-[220px]">
                {t.catalog.resetAll}
                <RefreshCw className="size-4" aria-hidden />
              </Button>
            </div>
          ) : (
            <div
              data-testid="catalog-grid"
              className={cn(
                "grid grid-cols-2 gap-x-2 gap-y-7 transition-opacity md:grid-cols-3 md:gap-x-4 md:gap-y-8 xl:gap-x-6 xl:gap-y-10",
                !sideOpen && "xl:grid-cols-4",
                isPending && "pointer-events-none opacity-50",
              )}
            >
              {result.items.map((product, i) => (
                <ProductCard key={product.id} product={product} priority={i < 3} />
              ))}
            </div>
          )}

          {result.total > 0 ? (
            <div className="flex flex-wrap items-center gap-x-8 gap-y-5 border-t border-line pt-7">
              <div className="flex w-60 max-w-full flex-col gap-2.5">
                <span className="text-[13px] text-grey">{f(t.catalog.shown, { shown, total: result.total })}</span>
                <div className="h-0.5 bg-line">
                  <div className="h-0.5 bg-ink transition-[width] duration-500" style={{ width: `${Math.round((shown / result.total) * 100)}%` }} />
                </div>
              </div>
              {canLoadMore ? (
                <Button variant="secondary" className="min-w-[220px]" disabled={isPending} onClick={() => navigate({ page: (state.page ?? 1) + 1 })}>
                  {isPending ? t.common.loading : t.catalog.loadMore}
                  <Plus className="size-4" aria-hidden />
                </Button>
              ) : null}
            </div>
          ) : null}
        </section>
      </div>

      {/* Мобильная панель: фильтры и сортировка в выдвижной панели */}
      <SheetRoot open={sheetOpen} onOpenChange={setSheetOpen}>
        <div className="sticky bottom-0 z-[6] grid grid-cols-2 gap-2 border-t border-line bg-bg px-4 pt-3 pb-5 md:px-8 xl:hidden">
          <Button onClick={() => setSheetOpen(true)} data-testid="open-filters">
            <span className="flex items-center gap-2.5">
              <SlidersHorizontal className="size-[18px]" aria-hidden />
              {t.catalog.filters}
            </span>
            {chips.length > 0 ? <span className="min-w-[22px] bg-bg px-1 text-center text-xs leading-[22px] font-bold text-accent">{chips.length}</span> : null}
          </Button>
          <Button variant="secondary" className="bg-bg" onClick={() => setSheetOpen(true)}>
            {t.catalog.sort}
          </Button>
        </div>
        <SheetContent
          side="bottom"
          className="h-[90dvh]"
          title={t.catalog.filters}
          closeLabel={t.common.close}
          footer={
            <div className="grid grid-cols-[auto_1fr] gap-2">
              <Button variant="secondary" align="center" onClick={reset} disabled={chips.length === 0}>
                {t.catalog.reset}
              </Button>
              <Button onClick={() => setSheetOpen(false)} disabled={isPending}>
                {isPending ? t.common.loading : p(result.total, t.catalog.showResults)}
              </Button>
            </div>
          }
        >
          <div className="px-4 py-4 md:px-6">
            <fieldset className="mb-4 flex flex-col">
              <legend className="mb-2 text-sm font-semibold">{t.catalog.sort}</legend>
              {SORT_OPTIONS.map((option) => (
                <label key={option} className="flex min-h-11 cursor-pointer items-center gap-3 text-[15px]">
                  <input
                    type="radio"
                    name="catalog-sort"
                    value={option}
                    checked={(state.sort ?? "popular") === option}
                    onChange={() => navigate({ sort: option })}
                    className="size-[18px] accent-accent"
                  />
                  {t.catalog.sorts[option]}
                </label>
              ))}
            </fieldset>
            {filterPanel}
          </div>
        </SheetContent>
      </SheetRoot>
    </>
  );
}
