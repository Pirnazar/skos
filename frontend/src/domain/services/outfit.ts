import type { Outfit, OutfitSlot, SavedLookItem, WardrobeImage, WardrobeItem, WardrobeRole, WardrobeSettings } from "../models/wardrobe";
import type { ProductVariant } from "../models/product";
import { isPurchasable } from "./inventory";

/** Порядок слоёв: верхняя одежда поверх верха; комплект занимает верх и низ. */
export const ROLE_ORDER: readonly WardrobeRole[] = ["outerwear", "tops", "sets", "bottoms"];

export function roleFor(
  settings: Pick<WardrobeSettings, "productTypeRoles" | "categoryRoles">,
  productTypeId: string | null | undefined,
  categorySlug: string,
): WardrobeRole | null {
  if (productTypeId && settings.productTypeRoles[productTypeId]) return settings.productTypeRoles[productTypeId] ?? null;
  return settings.categoryRoles[categorySlug] ?? null;
}

/** Кладёт товар в слот. Комплект вытесняет верх и низ, верх/низ вытесняют комплект. */
export function placeInOutfit(outfit: Outfit, slot: OutfitSlot): Outfit {
  const next: Partial<Record<WardrobeRole, OutfitSlot>> = { ...outfit, [slot.role]: slot };
  if (slot.role === "sets") {
    delete next.tops;
    delete next.bottoms;
  } else if (slot.role === "tops" || slot.role === "bottoms") {
    delete next.sets;
  }
  return next;
}

export function removeFromOutfit(outfit: Outfit, role: WardrobeRole): Outfit {
  const next = { ...outfit };
  delete next[role];
  return next;
}

export function outfitSlots(outfit: Outfit): OutfitSlot[] {
  return ROLE_ORDER.flatMap((role) => (outfit[role] ? [outfit[role]] : []));
}

export function variantOf(item: WardrobeItem, variantId: string | null): ProductVariant | null {
  return variantId ? (item.variants.find((v) => v.id === variantId) ?? null) : null;
}

/** Фото выбранного цвета: сначала снимок именно этого цвета, затем общее фото, затем первое. */
export function imageForColor(item: WardrobeItem, colorId: string | null): WardrobeImage | null {
  return (
    item.images.find((img) => colorId !== null && img.colorId === colorId) ??
    item.images.find((img) => img.colorId === null) ??
    item.images[0] ??
    null
  );
}

/** Цвет по умолчанию для слота: запрошенный, иначе первый с доступным вариантом. */
export function defaultColor(item: WardrobeItem, requested?: string | null): string | null {
  if (requested && item.colors.some((c) => c.id === requested)) return requested;
  return item.colors.find((c) => item.variants.some((v) => v.colorId === c.id && isPurchasable(v)))?.id ?? item.colors[0]?.id ?? null;
}

/** Если у цвета ровно один доступный размер (например, «единый») — выбираем его сразу. */
export function autoVariant(item: WardrobeItem, colorId: string | null): string | null {
  const options = item.variants.filter((v) => v.colorId === colorId && isPurchasable(v));
  return item.sizes.length === 1 && options.length === 1 ? (options[0]?.id ?? null) : null;
}

export interface OutfitCartCheck {
  readonly lines: ReadonlyArray<{ item: WardrobeItem; variant: ProductVariant }>;
  /** Слоты без выбранного размера. */
  readonly missingSize: readonly WardrobeRole[];
  /** Выбранный вариант закончился или не продаётся на этом рынке. */
  readonly unavailable: readonly WardrobeRole[];
}

export function checkOutfitForCart(outfit: Outfit, items: ReadonlyMap<string, WardrobeItem>): OutfitCartCheck {
  const lines: Array<{ item: WardrobeItem; variant: ProductVariant }> = [];
  const missingSize: WardrobeRole[] = [];
  const unavailable: WardrobeRole[] = [];
  for (const slot of outfitSlots(outfit)) {
    const item = items.get(slot.productId);
    const variant = item ? variantOf(item, slot.variantId) : null;
    if (!item || !slot.variantId) missingSize.push(slot.role);
    else if (!variant || !isPurchasable(variant)) unavailable.push(slot.role);
    else lines.push({ item, variant });
  }
  return { lines, missingSize, unavailable };
}

/** Для сохранения образа нужен конкретный вариант в каждом слоте. */
export function lookItemsFromOutfit(outfit: Outfit): SavedLookItem[] | null {
  const slots = outfitSlots(outfit);
  if (slots.length === 0 || slots.some((s) => !s.variantId)) return null;
  return slots.map((s) => ({ productId: s.productId, variantId: s.variantId!, role: s.role }));
}

export function outfitFromLook(items: readonly SavedLookItem[], catalog: ReadonlyMap<string, WardrobeItem>): Outfit {
  let outfit: Outfit = {};
  for (const saved of items) {
    const item = catalog.get(saved.productId);
    const variant = item ? variantOf(item, saved.variantId) : null;
    outfit = placeInOutfit(outfit, {
      role: saved.role,
      productId: saved.productId,
      colorId: variant?.colorId ?? null,
      variantId: variant ? saved.variantId : null,
    });
  }
  return outfit;
}
