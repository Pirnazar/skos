"use client";

import Link from "next/link";
import Image from "next/image";
import { useState } from "react";
import { Check } from "lucide-react";
import type { ProductSummary } from "@/domain/models/product";
import { useI18n } from "@/i18n/client";
import { ROUTES } from "@/config/navigation";
import { useAddToCart } from "@/features/cart/use-add-to-cart";
import { useCartStore } from "@/stores/cart-store";
import { remainingForCart } from "@/domain/services/inventory";
import { cn } from "@/lib/utils";
import { Badge, Skeleton } from "@/components/ui/misc";
import { FavoriteButton } from "./favorite-button";
import { Price } from "./price";
import { StockIndicator } from "./stock-indicator";

const CARD_SIZES = "(min-width: 1280px) 25vw, (min-width: 768px) 33vw, 50vw";

function QuickAdd({ product }: { product: ProductSummary }) {
  const { t, f } = useI18n();
  const addToCart = useAddToCart();
  const items = useCartStore((s) => s.items);
  const [addedSize, setAddedSize] = useState<string | null>(null);
  const quick = product.quickAdd;
  if (!quick || !product.price) return null;

  return (
    <div className="pointer-events-none absolute inset-x-2 bottom-2 hidden translate-y-3 flex-col gap-2.5 bg-surface p-3 opacity-0 transition-[transform,opacity] duration-300 ease-skos group-hover:pointer-events-auto group-hover:translate-y-0 group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:translate-y-0 group-focus-within:opacity-100 xl:flex">
      {addedSize ? (
        <span role="status" className="flex min-h-9 items-center gap-2 text-[13px] font-semibold text-accent">
          <Check className="size-[18px]" aria-hidden strokeWidth={2} />
          {t.common.added} · {addedSize}
        </span>
      ) : (
        <>
          <span className="text-[11px] font-semibold tracking-[0.1em] text-grey uppercase">
            {t.common.quickAdd} · {quick.colorName}
          </span>
          <div className="flex flex-wrap gap-1">
            {quick.sizes.map((size) => {
              const inCart = items.find((i) => i.variantId === size.variantId)?.quantity ?? 0;
              const disabled = remainingForCart(size.available, inCart) <= 0;
              return (
                <button
                  key={size.variantId}
                  type="button"
                  disabled={disabled}
                  aria-label={`${f(t.common.sizeAria, { size: size.label })} — ${disabled ? t.common.outOfStock : t.common.addToCart}`}
                  onClick={() => {
                    const result = addToCart({
                      productId: product.id,
                      variantId: size.variantId,
                      quantity: 1,
                      available: size.available,
                      productName: product.name,
                      colorName: quick.colorName,
                      sizeLabel: size.label,
                    });
                    if (result.added > 0) {
                      setAddedSize(size.label);
                      setTimeout(() => setAddedSize(null), 2400);
                    }
                  }}
                  className="h-9 min-w-10 border border-line px-2 text-[13px] font-medium enabled:hover:border-accent enabled:hover:bg-accent enabled:hover:text-bg disabled:text-muted disabled:line-through"
                >
                  {size.label}
                </button>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}

export function ProductCard({
  product,
  priority = false,
  small = false,
  quickAdd = true,
  sizes = CARD_SIZES,
}: {
  product: ProductSummary;
  priority?: boolean;
  small?: boolean;
  quickAdd?: boolean;
  sizes?: string;
}) {
  const { t, p, href } = useI18n();
  const link = href(ROUTES.product(product.slug));
  const [first, second] = product.images;
  const isOut = product.stockStatus === "out_of_stock";

  return (
    <article className={cn("group flex w-full flex-col", small ? "gap-2.5" : "gap-3")} data-testid="product-card">
      <div className="relative aspect-[3/4] w-full overflow-hidden" style={{ backgroundColor: product.tone }}>
        <Link href={link} tabIndex={-1} aria-hidden className="absolute inset-0 block">
          <span className={cn("absolute inset-0 block transition-transform duration-700 ease-skos group-hover:scale-[1.04]", isOut && "opacity-70")}>
            {first ? (
              <Image src={first.url} alt="" fill sizes={sizes} loading={priority ? "eager" : "lazy"} fetchPriority={priority ? "high" : "auto"} className="object-cover" />
            ) : (
              <span className="absolute inset-0 flex flex-col items-start justify-end gap-2 p-4 text-grey">
                <span className="text-xs leading-snug">{t.common.noPhoto}</span>
              </span>
            )}
            {second ? (
              <Image src={second.url} alt="" fill sizes={sizes} className="object-cover opacity-0 transition-opacity duration-500 group-hover:opacity-100" />
            ) : null}
          </span>
        </Link>
        <div className="pointer-events-none absolute top-2.5 left-2.5 flex gap-1.5">
          {product.isNew ? <Badge>{t.common.new}</Badge> : null}
          {isOut ? <Badge tone="dark">{t.common.outOfStock}</Badge> : null}
        </div>
        <FavoriteButton productId={product.id} productName={product.name} className="absolute top-0.5 right-0.5" />
        {quickAdd ? <QuickAdd product={product} /> : null}
      </div>

      <div className="flex flex-col gap-1.5">
        <Link href={link} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 hover:text-accent">
          <h3 className={cn("min-w-0 flex-[1_1_140px] leading-[1.4] font-medium text-pretty", small ? "text-[13px]" : "text-sm md:text-[15px]")}>
            {product.name}
          </h3>
          <Price price={product.price} compareAt={product.compareAtPrice} size={small ? "sm" : "md"} showDiscount={false} />
        </Link>
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
          <div className="flex items-center gap-[5px]">
            {product.colors.slice(0, 5).map((color) => (
              <span
                key={color.id}
                title={color.name}
                className="size-[11px] shadow-[inset_0_0_0_1px_rgb(32_37_34/0.22)]"
                style={{ backgroundColor: color.hex }}
              />
            ))}
            <span className="ml-1 text-xs text-grey">{p(product.colors.length, t.common.colorsCount)}</span>
          </div>
          <StockIndicator status={product.stockStatus} />
        </div>
      </div>
    </article>
  );
}

export function ProductCardSkeleton() {
  return (
    <div aria-hidden className="flex w-full flex-col gap-3">
      <Skeleton className="aspect-[3/4] w-full" />
      <Skeleton className="h-3.5 w-[78%]" />
      <Skeleton className="h-3.5 w-[40%]" />
    </div>
  );
}
