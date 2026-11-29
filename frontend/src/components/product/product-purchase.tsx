"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { AlertCircle, Check, Minus, Plus, Ruler, ShoppingBag, Sparkles } from "lucide-react";
import type { Product } from "@/domain/models/product";
import { defaultColorId, findVariant, isPurchasable, remainingForCart, sizesForColor, stockStatusFor } from "@/domain/services/inventory";
import { useI18n } from "@/i18n/client";
import { useAddToCart } from "@/features/cart/use-add-to-cart";
import { useCartQuantityOf } from "@/stores/cart-store";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { SheetContent, SheetRoot } from "@/components/ui/sheet";
import { FavoriteButton } from "./favorite-button";
import { Price } from "./price";
import { StockIndicator } from "./stock-indicator";
import { ROUTES } from "@/config/navigation";

function SizeChartTable({ product, selectedSizeId }: { product: Product; selectedSizeId: string | null }) {
  const { t } = useI18n();
  const chart = product.sizeChart;
  if (!chart) return <p className="p-6 text-sm text-grey">{t.product.noSizeChart}</p>;
  return (
    <div className="flex flex-col gap-4 p-4 md:p-6">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[440px] text-left text-sm tabular">
          <thead>
            <tr className="border-b-2 border-divider">
              {chart.columns.map((column) => (
                <th key={column} scope="col" className="py-2.5 pr-3 text-xs font-bold tracking-wide text-grey uppercase">
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {chart.rows.map((row) => (
              <tr key={row.sizeId} className={cn("border-b border-line", row.sizeId === selectedSizeId && "bg-tint")}>
                <th scope="row" className="py-2.5 pr-3 font-bold">
                  {product.sizes.find((s) => s.id === row.sizeId)?.label ?? row.sizeId}
                </th>
                {row.values.map((value, i) => (
                  <td key={i} className="py-2.5 pr-3">
                    {value}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs leading-normal text-grey">{chart.note ?? t.product.sizeChartNote}</p>
    </div>
  );
}

/**
 * Выбор варианта и покупка. Каждая пара «цвет + размер» — отдельный вариант со своим ID и остатком.
 * Недоступные сочетания нельзя выбрать; количество ограничено остатком с учётом уже лежащего в корзине.
 */
export function ProductPurchase({
  product,
  initialColor,
  wardrobe = false,
}: {
  product: Product;
  initialColor: string | null;
  /** Товар можно собрать в образ в виртуальной примерочной (роль определена настройками). */
  wardrobe?: boolean;
}) {
  const { t, f, href } = useI18n();
  const addToCart = useAddToCart();
  const [colorId, setColorId] = useState<string | null>(() => defaultColorId(product, initialColor));
  const [selectedSizeId, setSizeId] = useState<string | null>(() => (product.sizes.length === 1 ? (product.sizes[0]?.id ?? null) : null));
  const [rawQuantity, setQuantity] = useState(1);
  const [sizeError, setSizeError] = useState(0);
  const [justAdded, setJustAdded] = useState(false);
  const [chartOpen, setChartOpen] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [mainButtonVisible, setMainButtonVisible] = useState(true);
  const mainButton = useRef<HTMLDivElement>(null);

  const color = product.colors.find((c) => c.id === colorId) ?? null;
  const sizes = useMemo(() => (colorId ? sizesForColor(product, colorId) : []), [product, colorId]);
  // Размер, недоступный в выбранном цвете, не считается выбранным: нельзя купить несуществующий вариант.
  const sizeId = selectedSizeId && colorId && isPurchasable(findVariant(product, colorId, selectedSizeId)) ? selectedSizeId : null;
  const variant = colorId && sizeId ? findVariant(product, colorId, sizeId) : null;
  const purchasable = isPurchasable(variant);
  const inCart = useCartQuantityOf(variant?.id ?? null);
  const remaining = variant ? remainingForCart(variant.inventory.available, inCart) : 0;
  const sizeLabel = product.sizes.find((s) => s.id === sizeId)?.label ?? null;
  const anyPurchasable = product.variants.some(isPurchasable);
  // Количество никогда не превышает оставшийся остаток.
  const quantity = Math.max(1, Math.min(rawQuantity, Math.max(1, remaining)));

  // Цвет в URL (?color=) — ссылкой можно поделиться, без перезагрузки страницы.
  useEffect(() => {
    if (!colorId) return;
    const url = new URL(window.location.href);
    if (url.searchParams.get("color") === colorId) return;
    url.searchParams.set("color", colorId);
    window.history.replaceState(window.history.state, "", url);
  }, [colorId]);

  useEffect(() => {
    const el = mainButton.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => setMainButtonVisible(!!entry?.isIntersecting), { rootMargin: "0px 0px -40px 0px" });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const stockLine = (() => {
    if (!anyPurchasable) return { status: "out_of_stock" as const, text: t.common.outOfStock };
    if (!variant || !sizeLabel) return { status: product.stockStatus, text: undefined };
    if (variant.price === null) return { status: "out_of_stock" as const, text: t.common.priceUnavailableHint };
    const status = stockStatusFor(variant.inventory.available);
    if (status === "out_of_stock") return { status, text: f(t.product.outOfStockSize, { size: sizeLabel }) };
    if (status === "low_stock") return { status, text: f(t.product.lowStockSize, { n: variant.inventory.available, size: sizeLabel }) };
    return { status, text: f(t.product.inStockSize, { size: sizeLabel }) };
  })();

  const submit = (fromSheet = false) => {
    if (!variant || !sizeLabel || !color) {
      setSizeError((n) => n + 1);
      if (!fromSheet && window.matchMedia("(max-width: 1279px)").matches) setSheetOpen(true);
      return;
    }
    if (!purchasable || remaining <= 0) return;
    const result = addToCart({
      productId: product.id,
      variantId: variant.id,
      quantity,
      available: variant.inventory.available,
      productName: product.name,
      colorName: color.name,
      sizeLabel,
    });
    if (result.added > 0) {
      setJustAdded(true);
      setQuantity(1);
      setTimeout(() => setJustAdded(false), 2600);
    }
  };

  const showSizeError = sizeError > 0 && !sizeId;
  const addDisabled = !anyPurchasable || (variant !== null && (!purchasable || remaining <= 0));
  const price = variant?.price ?? product.price;
  const compareAt = variant ? variant.compareAtPrice : product.compareAtPrice;

  const sizeButtons = (inSheet: boolean) => (
    <div role="radiogroup" aria-label={t.common.size} aria-invalid={showSizeError} className={cn("grid gap-1.5", inSheet ? "grid-cols-1" : "grid-cols-4 md:grid-cols-6 xl:grid-cols-5")}>
      {sizes.map(({ size, variant: v, available, purchasable: ok }) => {
        const selected = size.id === sizeId;
        const status = !v ? t.product.notAvailableCombination : !ok ? t.common.outOfStock : available <= 3 ? f(t.common.lowStock, { n: available }) : t.common.inStock;
        return (
          <button
            key={size.id}
            type="button"
            role="radio"
            aria-checked={selected}
            disabled={!ok}
            aria-label={f(t.product.sizeOption, { size: size.label, status })}
            onClick={() => {
              setSizeId(size.id);
              setSizeError(0);
              if (inSheet) setSheetOpen(false);
            }}
            className={cn(
              "relative border text-sm font-semibold transition-colors",
              inSheet ? "flex h-14 items-center justify-between px-3 text-base" : "h-[52px]",
              selected ? "border-ink bg-ink text-bg" : showSizeError ? "border-error" : "border-line enabled:hover:border-ink",
              !ok && "cursor-not-allowed text-muted",
            )}
          >
            <span className={cn(!ok && "line-through")}>{size.label}</span>
            {inSheet ? <span className="text-xs font-medium text-grey">{status}</span> : null}
          </button>
        );
      })}
    </div>
  );

  return (
    <div className="flex flex-col gap-6 xl:gap-[26px]">
      <div className="flex flex-col gap-3">
        <Price price={price} compareAt={compareAt} size="lg" />
      </div>

      {/* Цвет */}
      <div className="flex flex-col gap-3 border-t-2 border-divider pt-[22px]">
        <span className="text-[13px]">
          <span className="text-grey">{t.common.color}:</span> <b>{color?.name ?? t.common.notSelected}</b>
        </span>
        <div role="radiogroup" aria-label={t.common.color} className="flex flex-wrap gap-2.5">
          {product.colors.map((c) => {
            const available = product.variants.some((v) => v.colorId === c.id && isPurchasable(v));
            const selected = c.id === colorId;
            return (
              <button
                key={c.id}
                type="button"
                role="radio"
                aria-checked={selected}
                aria-label={`${c.name}${available ? "" : ` — ${t.common.outOfStock}`}`}
                title={c.name}
                onClick={() => setColorId(c.id)}
                className={cn(
                  "relative size-11 shadow-[inset_0_0_0_1px_rgb(32_37_34/0.2)] outline-offset-[3px]",
                  selected ? "outline-[1.5px] outline-ink" : "outline-[1.5px] outline-transparent hover:outline-line",
                  !available && "opacity-45",
                )}
                style={{ backgroundColor: c.hex }}
              >
                {!available ? <span aria-hidden className="absolute inset-0 m-auto h-px w-[130%] -rotate-45 bg-ink/60" /> : null}
              </button>
            );
          })}
        </div>
      </div>

      {/* Размер */}
      <div className={cn("flex flex-col gap-3", sizeError > 0 && !sizeId && "animate-shake")} key={sizeError}>
        <div className="flex items-center justify-between">
          <span className="text-[13px]">
            <span className="text-grey">{t.common.size}:</span> <b>{sizeLabel ?? t.common.notSelected}</b>
          </span>
          <button type="button" onClick={() => setChartOpen(true)} className="flex h-11 items-center gap-1.5 text-[13px] font-semibold underline underline-offset-4">
            <Ruler className="size-4" aria-hidden />
            {t.common.sizeChart}
          </button>
        </div>
        {sizeButtons(false)}
        {showSizeError ? (
          <span role="alert" className="flex items-center gap-2 text-[13px] font-semibold text-error">
            <AlertCircle className="size-4" aria-hidden />
            {t.product.sizeRequired}
          </span>
        ) : null}
      </div>

      <StockIndicator status={stockLine.status} label={stockLine.text} className="text-[13px] font-medium" />

      {/* Количество и покупка */}
      <div ref={mainButton} className="flex flex-col gap-2">
        <div className="flex items-center gap-3">
          <span className="text-[13px] text-grey" id="qty-label">
            {t.common.quantity}
          </span>
          <div className="flex items-center border border-line" role="group" aria-labelledby="qty-label">
            <button
              type="button"
              aria-label={t.product.decrease}
              disabled={quantity <= 1}
              onClick={() => setQuantity(Math.max(1, quantity - 1))}
              className="flex size-11 items-center justify-center disabled:text-muted"
            >
              <Minus className="size-4" aria-hidden />
            </button>
            <output aria-live="polite" className="w-8 text-center text-sm font-semibold tabular" data-testid="pdp-quantity">
              {quantity}
            </output>
            <button
              type="button"
              aria-label={t.product.increase}
              disabled={!variant || quantity >= remaining}
              onClick={() => setQuantity(Math.min(remaining, quantity + 1))}
              className="flex size-11 items-center justify-center disabled:text-muted"
            >
              <Plus className="size-4" aria-hidden />
            </button>
          </div>
          {inCart > 0 ? <span className="text-xs text-grey">{f(t.product.inCart, { n: inCart })}</span> : null}
        </div>
        <div className="grid grid-cols-[1fr_56px] gap-2">
          <Button size="lg" onClick={() => submit()} disabled={addDisabled} className={cn(justAdded && "bg-accent-600")} data-testid="add-to-cart">
            {justAdded ? t.common.added : t.common.addToCart}
            {justAdded ? <Check className="size-5" aria-hidden /> : <ShoppingBag className="size-5" aria-hidden />}
          </Button>
          <FavoriteButton productId={product.id} productName={product.name} variant="outline" />
        </div>
        {variant && purchasable && remaining <= 0 ? <span className="text-xs text-sand-deep">{t.product.maxInCart}</span> : null}
        {wardrobe ? (
          <Link
            href={href(ROUTES.tryOnProduct(product.id, colorId))}
            className="inline-flex min-h-12 items-center justify-between gap-4 border border-line px-5 text-sm font-semibold transition-colors hover:border-ink"
            data-testid="pdp-try-on"
          >
            {t.product.tryOnLink}
            <Sparkles className="size-5" aria-hidden />
          </Link>
        ) : null}
      </div>

      {/* Mobile: закреплённая панель покупки, когда основная кнопка ушла с экрана */}
      <div
        className={cn(
          "fixed inset-x-0 bottom-0 z-30 grid grid-cols-[auto_1fr] items-center gap-3.5 border-t border-line bg-bg px-4 pt-3 pb-[max(16px,env(safe-area-inset-bottom))] transition-transform duration-300 md:px-8 xl:hidden",
          mainButtonVisible ? "translate-y-full" : "translate-y-0",
        )}
        aria-hidden={mainButtonVisible}
        inert={mainButtonVisible}
      >
        <div className="flex flex-col">
          <Price price={price} size="md" showDiscount={false} />
          <span className="text-[11px] text-grey">{sizeLabel ? f(t.product.stickyHint, { size: sizeLabel }) : t.common.chooseSize}</span>
        </div>
        <Button onClick={() => submit()} disabled={addDisabled}>
          {justAdded ? t.common.added : sizeLabel ? t.product.stickyAdd : t.common.chooseSize}
          <ShoppingBag className="size-[18px]" aria-hidden />
        </Button>
      </div>

      <SheetRoot open={sheetOpen} onOpenChange={setSheetOpen}>
        <SheetContent side="bottom" title={t.product.sheetTitle} closeLabel={t.common.close} bodyClassName="px-4 py-4">
          {sizeButtons(true)}
          <button type="button" onClick={() => { setSheetOpen(false); setChartOpen(true); }} className="mt-3 flex h-11 items-center gap-1.5 text-[13px] font-semibold underline underline-offset-4">
            <Ruler className="size-4" aria-hidden />
            {t.common.sizeChart}
          </button>
        </SheetContent>
      </SheetRoot>

      <SheetRoot open={chartOpen} onOpenChange={setChartOpen}>
        <SheetContent side="center" title={`${t.common.sizeChart} · ${product.category.name}`} closeLabel={t.common.close}>
          <SizeChartTable product={product} selectedSizeId={sizeId} />
        </SheetContent>
      </SheetRoot>
    </div>
  );
}
