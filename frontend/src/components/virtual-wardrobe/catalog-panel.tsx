"use client";

import { useEffect } from "react";
import Image from "next/image";
import { useInfiniteQuery } from "@tanstack/react-query";
import { Check, Plus, RefreshCw, Sparkles } from "lucide-react";
import { formatMoney } from "@/domain/models/money";
import type { Outfit, WardrobeItem, WardrobeRole } from "@/domain/models/wardrobe";
import { imageForColor } from "@/domain/services/outfit";
import { useI18n } from "@/i18n/client";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/misc";
import { wardrobeApi } from "@/features/virtual-wardrobe/api";
import type { WardrobeText } from "@/features/virtual-wardrobe/i18n";

const PAGE_SIZE = 12;
export type RoleFilter = WardrobeRole | "all";
const FILTERS: readonly RoleFilter[] = ["all", "tops", "bottoms", "outerwear", "sets"];

function WardrobeCard({
  item,
  inOutfit,
  onAdd,
  text,
}: {
  item: WardrobeItem;
  inOutfit: boolean;
  onAdd: (item: WardrobeItem) => void;
  text: WardrobeText;
}) {
  const image = imageForColor(item, item.colors[0]?.id ?? null);
  const priced = item.price ? text.catalog.from.replace("{price}", formatMoney(item.price)) : text.catalog.noPrice;
  return (
    <li className="flex flex-col gap-2" data-testid="wardrobe-card">
      <div className="relative aspect-[3/4] overflow-hidden" style={{ backgroundColor: item.tone }}>
        {image ? (
          <Image src={image.thumbUrl} alt={image.alt || item.name} fill sizes="(min-width: 1280px) 14vw, (min-width: 768px) 30vw, 46vw" className="object-cover" />
        ) : null}
        {item.tryOnAvailable ? (
          <span className="absolute top-2 left-2 inline-flex items-center gap-1 bg-bg/90 px-1.5 py-1 text-[10px] font-bold tracking-wide uppercase">
            <Sparkles className="size-3" aria-hidden /> AI
          </span>
        ) : null}
        {image?.isDemo ? (
          <span className="absolute bottom-2 left-2 bg-bg/90 px-1.5 py-1 text-[10px] font-semibold text-grey">demo</span>
        ) : null}
      </div>
      <div className="flex min-h-[3.5rem] flex-col gap-0.5">
        <span className="line-clamp-2 text-[13px] leading-snug font-medium">{item.name}</span>
        <span className="text-xs text-grey tabular">{priced}</span>
        {!item.tryOnAvailable && item.tryOnUnavailableReason ? (
          <span className="text-[11px] leading-snug text-muted">{text.catalog.reason[item.tryOnUnavailableReason] ?? ""}</span>
        ) : null}
      </div>
      <Button
        variant={inOutfit ? "primary" : "secondary"}
        size="sm"
        onClick={() => onAdd(item)}
        aria-pressed={inOutfit}
        aria-label={`${inOutfit ? text.catalog.inOutfit : text.catalog.add}: ${item.name}`}
        data-testid="wardrobe-add"
      >
        {inOutfit ? text.catalog.inOutfit : text.catalog.add}
        {inOutfit ? <Check className="size-4" aria-hidden /> : <Plus className="size-4" aria-hidden />}
      </Button>
    </li>
  );
}

export function CatalogPanel({
  filter,
  onFilter,
  outfit,
  onAdd,
  onItems,
  text,
}: {
  filter: RoleFilter;
  onFilter: (filter: RoleFilter) => void;
  outfit: Outfit;
  onAdd: (item: WardrobeItem) => void;
  onItems: (items: readonly WardrobeItem[]) => void;
  text: WardrobeText;
}) {
  const { locale, f } = useI18n();
  const roles: WardrobeRole[] = filter === "all" ? ["tops", "bottoms", "outerwear", "sets"] : [filter];
  const query = useInfiniteQuery({
    queryKey: ["wardrobe", "catalog", filter, locale],
    initialPageParam: 1,
    queryFn: ({ pageParam, signal }) => wardrobeApi.catalog({ roles, page: pageParam, pageSize: PAGE_SIZE, locale }, signal),
    getNextPageParam: (last) => (last.page * last.pageSize < last.total ? last.page + 1 : undefined),
  });
  const items = query.data?.pages.flatMap((p) => p.items) ?? [];
  const total = query.data?.pages[0]?.total ?? 0;
  useEffect(() => {
    if (query.data) onItems(query.data.pages.flatMap((p) => p.items));
  }, [query.data, onItems]);
  const inOutfit = new Set(Object.values(outfit).map((slot) => slot?.productId));

  return (
    <section aria-labelledby="wardrobe-catalog" className="flex flex-col gap-4">
      <h2 id="wardrobe-catalog" className="text-xl font-medium tracking-[-0.02em]">
        {text.catalog.title}
      </h2>
      <div role="group" aria-label={text.catalog.filter} className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 md:mx-0 md:flex-wrap md:px-0">
        {FILTERS.map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={filter === value}
            onClick={() => onFilter(value)}
            className={cn(
              "h-10 shrink-0 border px-3.5 text-[13px] font-semibold transition-colors",
              filter === value ? "border-ink bg-ink text-bg" : "border-line hover:border-ink",
            )}
          >
            {text.roles[value]}
          </button>
        ))}
      </div>

      {query.isPending ? (
        <ul className="grid grid-cols-2 gap-x-3 gap-y-6 md:grid-cols-3" aria-busy="true">
          {Array.from({ length: 6 }, (_, i) => (
            <li key={i} className="flex flex-col gap-2">
              <Skeleton className="aspect-[3/4]" />
              <Skeleton className="h-4 w-3/4" />
              <Skeleton className="h-10" />
            </li>
          ))}
        </ul>
      ) : query.isError ? (
        <div role="alert" className="flex flex-col items-start gap-3 bg-surface p-5 text-sm">
          <p>{text.catalog.error}</p>
          <Button variant="secondary" size="sm" onClick={() => void query.refetch()}>
            {text.catalog.retry}
            <RefreshCw className="size-4" aria-hidden />
          </Button>
        </div>
      ) : items.length === 0 ? (
        <p className="bg-surface p-5 text-sm text-grey">{text.catalog.empty}</p>
      ) : (
        <>
          <ul className="grid grid-cols-2 gap-x-3 gap-y-6 md:grid-cols-3">
            {items.map((item) => (
              <WardrobeCard key={item.productId} item={item} inOutfit={inOutfit.has(item.productId)} onAdd={onAdd} text={text} />
            ))}
          </ul>
          <div className="flex flex-col items-start gap-2">
            <span className="text-xs text-grey" aria-live="polite">
              {f(text.catalog.shown, { shown: items.length, total })}
            </span>
            {query.hasNextPage ? (
              <Button variant="secondary" size="sm" onClick={() => void query.fetchNextPage()} disabled={query.isFetchingNextPage}>
                {text.catalog.loadMore}
                <Plus className="size-4" aria-hidden />
              </Button>
            ) : null}
          </div>
        </>
      )}
    </section>
  );
}
