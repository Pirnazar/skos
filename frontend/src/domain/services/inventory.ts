import type { Product, ProductSize, ProductVariant, StockStatus } from "../models/product";

/** Порог «осталось мало» — единый для mock и UI. */
export const LOW_STOCK_THRESHOLD = 3;

export function stockStatusFor(available: number): StockStatus {
  if (available <= 0) return "out_of_stock";
  if (available <= LOW_STOCK_THRESHOLD) return "low_stock";
  return "in_stock";
}

export function findVariant(product: Pick<Product, "variants">, colorId: string, sizeId: string): ProductVariant | null {
  return product.variants.find((v) => v.colorId === colorId && v.sizeId === sizeId) ?? null;
}

export function isPurchasable(variant: ProductVariant | null | undefined): variant is ProductVariant {
  return !!variant && variant.price !== null && variant.inventory.available > 0;
}

export interface SizeAvailability {
  readonly size: ProductSize;
  /** null — такого сочетания цвета и размера не существует. */
  readonly variant: ProductVariant | null;
  readonly available: number;
  readonly purchasable: boolean;
}

export function sizesForColor(product: Pick<Product, "sizes" | "variants">, colorId: string): SizeAvailability[] {
  return product.sizes.map((size) => {
    const variant = findVariant(product, colorId, size.id);
    return {
      size,
      variant,
      available: variant?.inventory.available ?? 0,
      purchasable: isPurchasable(variant),
    };
  });
}

/** Цвет по умолчанию: запрошенный (если есть у товара), иначе первый с доступными вариантами. */
export function defaultColorId(product: Pick<Product, "colors" | "variants">, requested?: string | null): string | null {
  if (requested && product.colors.some((c) => c.id === requested)) return requested;
  const withStock = product.colors.find((c) => product.variants.some((v) => v.colorId === c.id && isPurchasable(v)));
  return withStock?.id ?? product.colors[0]?.id ?? null;
}

/** Сколько ещё можно добавить с учётом того, что уже лежит в корзине. */
export function remainingForCart(available: number, alreadyInCart: number): number {
  return Math.max(0, available - Math.max(0, alreadyInCart));
}
