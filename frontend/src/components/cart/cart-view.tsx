"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle, ArrowLeft, ArrowRight, Info, Minus, Plus, RefreshCw, ShoppingBag, Trash2 } from "lucide-react";
import { toast } from "sonner";
import type { ValidatedCartLine } from "@/domain/models/cart";
import { formatMoney } from "@/domain/models/money";
import { stockStatusFor } from "@/domain/services/inventory";
import { useI18n } from "@/i18n/client";
import { ROUTES } from "@/config/navigation";
import { useCartValidation } from "@/features/cart/use-cart-validation";
import { useCartStore } from "@/stores/cart-store";
import { Button } from "@/components/ui/button";
import { Notice, Skeleton } from "@/components/ui/misc";
import { ProductImage } from "@/components/product/product-image";
import { StockIndicator } from "@/components/product/stock-indicator";
import { FavoriteButton } from "@/components/product/favorite-button";
import { cn } from "@/lib/utils";

function LineStatus({ line }: { line: ValidatedCartLine }) {
  const { t, f } = useI18n();
  const text =
    line.status === "quantity_adjusted"
      ? f(t.cart.statusAdjusted, { n: line.quantity })
      : line.status === "out_of_stock"
        ? t.cart.statusOut
        : line.status === "not_found"
          ? t.cart.statusNotFound
          : line.status === "price_unavailable"
            ? t.cart.statusNoPrice
            : null;
  if (!text) return null;
  return (
    <span role="status" className="flex items-start gap-1.5 text-xs font-medium text-error">
      <AlertCircle className="mt-px size-3.5 shrink-0" aria-hidden />
      {text}
    </span>
  );
}

function CartRow({ line }: { line: ValidatedCartLine }) {
  const { t, f, href } = useI18n();
  const setQuantity = useCartStore((s) => s.setQuantity);
  const remove = useCartStore((s) => s.remove);
  const restore = useCartStore((s) => s.restore);
  const changeVariant = useCartStore((s) => s.changeVariant);
  const quantity = useCartStore((s) => s.items.find((i) => i.variantId === line.variantId)?.quantity ?? line.quantity);
  const product = line.product;
  const link = product ? href(ROUTES.product(product.slug)) : undefined;
  const blocked = line.status === "out_of_stock" || line.status === "not_found" || line.status === "price_unavailable";
  const atMax = quantity >= line.available;

  const onRemove = () => {
    const removed = remove(line.variantId);
    if (!removed) return;
    toast(t.cart.removed, {
      description: product?.name,
      action: { label: t.common.undo, onClick: () => restore(removed.item, removed.index) },
      duration: 6000,
    });
  };

  const onSize = (variantId: string) => {
    const alt = line.alternatives.find((a) => a.variantId === variantId);
    if (!alt) return;
    const outcome = changeVariant(line.variantId, variantId, alt.available);
    const message =
      outcome === "merged" ? t.cart.sizeMerged : outcome === "limited" ? t.cart.sizeLimited : outcome === "rejected" ? t.cart.sizeRejected : t.cart.sizeChanged;
    if (outcome === "rejected") toast.error(message);
    else toast(message, { description: `${product?.name ?? ""} · ${alt.sizeLabel}` });
  };

  const stepper = (
    <div className="flex w-fit items-center border border-line" role="group" aria-label={t.common.quantity}>
      <button
        type="button"
        aria-label={t.product.decrease}
        disabled={quantity <= 1 || blocked}
        onClick={() => setQuantity(line.variantId, quantity - 1, line.available)}
        className="flex size-11 items-center justify-center disabled:text-muted xl:size-10"
      >
        <Minus className="size-4" aria-hidden />
      </button>
      <output className="w-8 text-center text-sm font-semibold tabular" aria-live="polite" data-testid="cart-quantity">
        {quantity}
      </output>
      <button
        type="button"
        aria-label={t.product.increase}
        disabled={atMax || blocked}
        onClick={() => setQuantity(line.variantId, quantity + 1, line.available)}
        className="flex size-11 items-center justify-center disabled:text-muted xl:size-10"
      >
        <Plus className="size-4" aria-hidden />
      </button>
    </div>
  );

  return (
    <li
      data-testid="cart-line"
      aria-label={product ? f(t.cart.lineAria, { name: product.name, color: product.colorName, size: product.sizeLabel }) : undefined}
      className="grid grid-cols-[96px_minmax(0,1fr)] items-start gap-x-4 border-b border-line py-5 xl:grid-cols-[120px_minmax(0,1fr)_140px_120px_120px] xl:gap-x-6 xl:py-6"
    >
      {link ? (
        <Link href={link} tabIndex={-1} aria-hidden>
          <ProductImage image={product?.image} tone={product?.tone ?? "#E7E4DC"} sizes="120px" className="h-32 w-24 xl:h-40 xl:w-[120px]" />
        </Link>
      ) : (
        <div className="h-32 w-24 bg-skeleton xl:h-40 xl:w-[120px]" />
      )}
      <div className="flex min-h-32 min-w-0 flex-col gap-2 xl:min-h-40">
        <div className="flex justify-between gap-2">
          {link ? (
            <Link href={link} className="text-[15px] leading-snug font-medium hover:text-accent">
              {product?.name}
            </Link>
          ) : (
            <span className="text-[15px] font-medium">{t.cart.statusNotFound}</span>
          )}
          <span className="text-sm font-bold whitespace-nowrap tabular xl:hidden">{line.lineTotal ? formatMoney(line.lineTotal) : "—"}</span>
        </div>
        {product ? (
          <>
            <span className="text-[13px] text-grey">
              {t.common.color}: {product.colorName}
            </span>
            <label className="flex items-center gap-2 text-[13px] text-grey">
              {t.common.size}:
              <select
                value={line.variantId}
                onChange={(event) => onSize(event.target.value)}
                disabled={line.alternatives.length === 0}
                className="h-9 border border-line bg-surface px-2 text-[13px] font-semibold text-ink"
              >
                <option value={line.variantId}>{product.sizeLabel}</option>
                {line.alternatives.map((alt) => (
                  <option key={alt.variantId} value={alt.variantId} disabled={alt.available <= 0}>
                    {alt.sizeLabel}
                    {alt.available <= 0 ? ` — ${t.common.outOfStock}` : ""}
                  </option>
                ))}
              </select>
            </label>
            {!blocked ? <StockIndicator status={stockStatusFor(line.available)} label={line.available <= 3 ? f(t.common.lowStock, { n: line.available }) : undefined} /> : null}
            {line.unitPrice ? <span className="text-xs text-grey xl:hidden">{f(t.cart.unitPrice, { price: formatMoney(line.unitPrice) })}</span> : null}
          </>
        ) : null}
        <LineStatus line={line} />
        {atMax && !blocked ? <span className="text-xs text-sand-deep">{t.cart.maxReached}</span> : null}
        <div className="mt-auto flex flex-wrap items-center justify-between gap-3">
          <div className="xl:hidden">{stepper}</div>
          <div className="flex items-center gap-4">
            {line.productId && product ? <FavoriteButton productId={line.productId} productName={product.name} className="-ml-3" /> : null}
            <button type="button" onClick={onRemove} className="flex min-h-11 items-center gap-1.5 text-[13px] font-medium text-grey hover:text-ink">
              <Trash2 className="size-4" aria-hidden />
              {t.common.remove}
            </button>
          </div>
        </div>
      </div>
      <div className="hidden xl:block">{stepper}</div>
      <span className="hidden text-[15px] leading-10 text-grey tabular xl:block">{line.unitPrice ? formatMoney(line.unitPrice) : "—"}</span>
      <span className="hidden text-base leading-10 font-bold tabular xl:block">{line.lineTotal ? formatMoney(line.lineTotal) : "—"}</span>
    </li>
  );
}

export function CartView() {
  const { t, p, href } = useI18n();
  const router = useRouter();
  const { data, hydrated, items, isPending, isError, refetch, isFetching } = useCartValidation();

  if (!hydrated || (items.length > 0 && isPending && !data)) {
    return (
      <div className="container-skos grid gap-8 pb-20 xl:grid-cols-12 xl:gap-6" aria-busy="true">
        <div className="flex flex-col gap-5 xl:col-span-8">
          <span className="sr-only">{t.cart.validating}</span>
          {[0, 1].map((i) => (
            <div key={i} className="grid grid-cols-[96px_1fr] gap-4 border-b border-line py-5">
              <Skeleton className="h-32 w-24" />
              <div className="flex flex-col gap-3">
                <Skeleton className="h-4 w-2/3" />
                <Skeleton className="h-3 w-1/3" />
                <Skeleton className="h-3 w-1/4" />
              </div>
            </div>
          ))}
        </div>
        <Skeleton className="h-72 xl:col-span-4" />
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="container-skos flex animate-rise flex-col items-start gap-[18px] border-t-2 border-divider pt-10 pb-24">
        <ShoppingBag className="size-9" strokeWidth={1.25} aria-hidden />
        <h2 className="text-[26px] leading-tight font-medium tracking-tight md:text-[32px]">{t.cart.emptyTitle}</h2>
        <p className="max-w-[440px] text-[15px] leading-relaxed text-grey">{t.cart.emptyText}</p>
        <div className="flex flex-wrap gap-2">
          <Button asChild className="min-w-60">
            <Link href={href(ROUTES.catalog)}>
              {t.common.toCatalog}
              <ArrowRight className="size-[18px]" aria-hidden />
            </Link>
          </Button>
          <Button asChild variant="secondary" align="start">
            <Link href={href(ROUTES.favorites)}>{t.nav.favorites}</Link>
          </Button>
        </div>
      </div>
    );
  }

  // Порядок строк — как в корзине пользователя; данные — из валидации.
  const byId = new Map(data?.lines.map((l) => [l.variantId, l]) ?? []);
  const lines = items.map((i) => byId.get(i.variantId)).filter((l): l is ValidatedCartLine => !!l);
  const ready = !!data?.isCheckoutReady && !isFetching;
  const count = items.reduce((acc, i) => acc + i.quantity, 0);
  const subtotal = data?.subtotal ? formatMoney(data.subtotal) : "—";

  return (
    <div className="container-skos grid items-start gap-8 pb-14 xl:grid-cols-12 xl:gap-6 xl:pb-24">
      <div className="min-w-0 xl:col-span-8">
        {isError ? (
          <Notice tone="error" role="alert" icon={<AlertCircle />} className="mb-4">
            <span className="flex flex-wrap items-center gap-3">
              {t.cart.validationError}
              <button type="button" onClick={() => void refetch()} className="inline-flex items-center gap-1.5 underline underline-offset-4">
                <RefreshCw className="size-3.5" aria-hidden />
                {t.common.retry}
              </button>
            </span>
          </Notice>
        ) : null}
        <div className="hidden grid-cols-[120px_minmax(0,1fr)_140px_120px_120px] gap-x-6 border-b-2 border-divider pb-3 xl:grid">
          <span className="kicker col-span-2 text-grey">{t.cart.columns.product}</span>
          <span className="kicker text-grey">{t.cart.columns.quantity}</span>
          <span className="kicker text-grey">{t.cart.columns.price}</span>
          <span className="kicker text-grey">{t.cart.columns.total}</span>
        </div>
        <ul aria-busy={isFetching} className={cn("transition-opacity", isFetching && "opacity-80")}>
          {lines.map((line) => (
            <CartRow key={line.variantId} line={line} />
          ))}
        </ul>
        <Link href={href(ROUTES.catalog)} className="mt-5 inline-flex min-h-11 items-center gap-2 text-sm font-semibold">
          <ArrowLeft className="size-4" aria-hidden />
          {t.common.continueShopping}
        </Link>
      </div>

      <div className="sticky bottom-0 z-[6] -mx-4 flex flex-col gap-2.5 border-t border-line bg-bg px-4 pt-3 pb-5 md:-mx-8 md:px-8 xl:hidden">
        <div className="flex items-baseline justify-between">
          <span className="text-sm font-semibold">
            {t.common.total} · {p(count, t.common.items)}
          </span>
          <span className="text-xl font-bold tabular">{subtotal}</span>
        </div>
        <Button disabled={!ready} onClick={() => router.push(href(ROUTES.checkout))}>
          {t.cart.checkout}
          <ArrowRight className="size-[18px]" aria-hidden />
        </Button>
      </div>
      <aside className="flex flex-col gap-3.5 bg-surface p-5 md:p-7 xl:sticky xl:top-24 xl:col-span-4" aria-label={t.cart.summary}>
        <h2 className="text-xl font-semibold tracking-tight">{t.cart.summary}</h2>
        <div className="flex justify-between text-sm">
          <span className="text-grey">{p(count, t.common.items)}</span>
          <span className="tabular">{subtotal}</span>
        </div>
        <div className="flex justify-between text-sm">
          <span className="text-grey">{t.cart.shipping}</span>
          <span>{t.cart.shippingLater}</span>
        </div>
        <div className="flex items-baseline justify-between border-t-2 border-divider pt-3.5">
          <span className="text-base font-semibold">{t.common.total}</span>
          <span className="text-[26px] font-bold tabular" data-testid="cart-total">
            {subtotal}
          </span>
        </div>
        {!ready && data && !data.isCheckoutReady ? <p className="text-xs font-medium text-error">{t.cart.fixIssues}</p> : null}
        <Button size="lg" className="mt-1.5" disabled={!ready} onClick={() => router.push(href(ROUTES.checkout))} data-testid="to-checkout">
          {t.cart.checkout}
          <ArrowRight className="size-5" aria-hidden />
        </Button>
        <p className="flex items-start gap-2.5 text-xs leading-normal text-grey">
          <Info className="size-4 shrink-0" aria-hidden />
          {t.cart.note}
        </p>
      </aside>

    </div>
  );
}
