"use client";

import Image from "next/image";
import Link from "next/link";
import { Bookmark, ExternalLink, ShoppingBag, X } from "lucide-react";
import { formatMoney, sum, type Money } from "@/domain/models/money";
import type { Outfit, OutfitSlot, WardrobeItem } from "@/domain/models/wardrobe";
import { imageForColor, outfitSlots, variantOf } from "@/domain/services/outfit";
import { isPurchasable, stockStatusFor } from "@/domain/services/inventory";
import { ROUTES } from "@/config/navigation";
import { useI18n } from "@/i18n/client";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/form-controls";
import type { WardrobeText } from "@/features/virtual-wardrobe/i18n";
import { cn } from "@/lib/utils";

function SlotRow({
  slot,
  item,
  onChange,
  onRemove,
  text,
}: {
  slot: OutfitSlot;
  item: WardrobeItem;
  onChange: (slot: OutfitSlot) => void;
  onRemove: () => void;
  text: WardrobeText;
}) {
  const { t, href } = useI18n();
  const image = imageForColor(item, slot.colorId);
  const variant = variantOf(item, slot.variantId);
  const sizeOptions = item.sizes.map((size) => {
    const v = item.variants.find((x) => x.colorId === slot.colorId && x.sizeId === size.id) ?? null;
    return { size, variant: v, ok: isPurchasable(v) };
  });
  const status = variant ? (variant.price === null ? null : stockStatusFor(variant.inventory.available)) : null;
  const selectId = `size-${slot.role}`;
  return (
    <li className="grid grid-cols-[72px_1fr] gap-3 border-t border-line pt-4" data-testid={`outfit-slot-${slot.role}`}>
      <div className="relative aspect-[3/4] overflow-hidden" style={{ backgroundColor: item.tone }}>
        {image ? <Image src={image.thumbUrl} alt={image.alt || item.name} fill sizes="72px" className="object-cover" /> : null}
      </div>
      <div className="flex min-w-0 flex-col gap-2">
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 flex-col">
            <span className="text-[11px] font-bold tracking-[0.12em] text-grey uppercase">{text.rolesSingle[slot.role]}</span>
            <Link href={href(ROUTES.product(item.slug))} className="line-clamp-2 text-[13px] leading-snug font-medium hover:underline">
              {item.name}
            </Link>
          </div>
          <button
            type="button"
            onClick={onRemove}
            aria-label={`${text.outfit.remove}: ${item.name}`}
            className="flex size-9 shrink-0 items-center justify-center hover:bg-ink/[0.06]"
          >
            <X className="size-4" aria-hidden />
          </button>
        </div>
        {item.colors.length > 0 ? (
          <div role="radiogroup" aria-label={`${text.outfit.color}: ${item.name}`} className="flex flex-wrap gap-2">
            {item.colors.map((c) => (
              <button
                key={c.id}
                type="button"
                role="radio"
                aria-checked={c.id === slot.colorId}
                aria-label={c.name}
                title={c.name}
                onClick={() => onChange({ ...slot, colorId: c.id, variantId: null })}
                className={cn(
                  "size-8 shadow-[inset_0_0_0_1px_rgb(32_37_34/0.2)] outline-[1.5px] outline-offset-2",
                  c.id === slot.colorId ? "outline-ink" : "outline-transparent hover:outline-line",
                )}
                style={{ backgroundColor: c.hex }}
              />
            ))}
          </div>
        ) : null}
        <label htmlFor={selectId} className="sr-only">
          {`${text.outfit.size}: ${item.name}`}
        </label>
        <NativeSelect
          id={selectId}
          value={slot.variantId ?? ""}
          onChange={(event) => onChange({ ...slot, variantId: event.target.value || null })}
          className="h-11 text-sm"
          aria-invalid={!slot.variantId}
          data-testid={`size-select-${slot.role}`}
        >
          <option value="">{text.outfit.chooseSize}</option>
          {sizeOptions.map(({ size, variant: v, ok }) =>
            v ? (
              <option key={size.id} value={v.id} disabled={!ok}>
                {size.label}
                {ok ? "" : ` — ${v.price === null ? text.outfit.notForMarket : text.outfit.stock.out_of_stock}`}
              </option>
            ) : null,
          )}
        </NativeSelect>
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-semibold tabular">{variant?.price ? formatMoney(variant.price) : item.price ? formatMoney(item.price) : t.common.priceUnavailable}</span>
          {status ? <span className={cn(status === "out_of_stock" ? "text-muted" : status === "low_stock" ? "text-sand-deep" : "text-grey")}>{text.outfit.stock[status]}</span> : null}
        </div>
        <Link href={href(ROUTES.product(item.slug))} className="inline-flex items-center gap-1 text-xs text-grey underline underline-offset-4">
          {text.outfit.sizeChart}
          <ExternalLink className="size-3" aria-hidden />
        </Link>
      </div>
    </li>
  );
}

export function OutfitPanel({
  outfit,
  items,
  onChange,
  onRemove,
  onAddToCart,
  onSave,
  saving,
  text,
}: {
  outfit: Outfit;
  items: ReadonlyMap<string, WardrobeItem>;
  onChange: (slot: OutfitSlot) => void;
  onRemove: (role: OutfitSlot["role"]) => void;
  onAddToCart: () => void;
  onSave: () => void;
  saving: boolean;
  text: WardrobeText;
}) {
  const slots = outfitSlots(outfit).filter((slot) => items.has(slot.productId));
  // Until a size is chosen the slot contributes its "from" price, and the total is labelled accordingly.
  const prices = slots.flatMap((slot) => {
    const item = items.get(slot.productId)!;
    const price = variantOf(item, slot.variantId)?.price ?? item.price;
    return price ? [price] : [];
  });
  const exact = slots.every((slot) => variantOf(items.get(slot.productId)!, slot.variantId)?.price);
  const currency = prices[0]?.currency;
  const total: Money | null = currency ? sum(prices, currency) : null;

  return (
    <section aria-labelledby="wardrobe-outfit" className="flex flex-col gap-4 bg-surface p-4 md:p-5">
      <h2 id="wardrobe-outfit" className="text-xl font-medium tracking-[-0.02em]">
        {text.outfit.title}
      </h2>
      {slots.length === 0 ? (
        <p className="text-sm text-grey">{text.preview.empty}</p>
      ) : (
        <ul className="flex flex-col gap-4">
          {slots.map((slot) => (
            <SlotRow key={slot.role} slot={slot} item={items.get(slot.productId)!} onChange={onChange} onRemove={() => onRemove(slot.role)} text={text} />
          ))}
        </ul>
      )}
      {slots.length > 0 ? (
        <>
          <div className="flex items-center justify-between border-t-2 border-divider pt-3 text-sm">
            <span className="text-grey">{prices.length < slots.length ? text.outfit.totalPartial : exact ? text.outfit.total : text.outfit.totalFrom}</span>
            <span className="text-base font-bold tabular" data-testid="outfit-total">
              {total ? formatMoney(total) : "—"}
            </span>
          </div>
          <p className="text-xs leading-normal text-grey">{text.outfit.sizeDisclaimer}</p>
          <div className="grid gap-2">
            <Button onClick={onAddToCart} data-testid="outfit-add-to-cart">
              {text.outfit.addToCart}
              <ShoppingBag className="size-5" aria-hidden />
            </Button>
            <Button variant="secondary" onClick={onSave} disabled={saving} data-testid="outfit-save">
              {saving ? text.outfit.saving : text.outfit.save}
              <Bookmark className="size-5" aria-hidden />
            </Button>
          </div>
        </>
      ) : null}
    </section>
  );
}
