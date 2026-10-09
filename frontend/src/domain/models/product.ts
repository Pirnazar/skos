import type { Money } from "./money";

export type StockStatus = "in_stock" | "low_stock" | "out_of_stock";

/** Остаток конкретного товарного варианта. */
export interface Inventory {
  /** Сколько единиц можно заказать прямо сейчас. */
  readonly available: number;
  readonly status: StockStatus;
}

export interface ProductImage {
  readonly url: string;
  readonly alt: string;
  readonly width: number;
  readonly height: number;
  /** Демонстрационная иллюстрация, не фотография реального товара SKOS. */
  readonly isDemo: boolean;
}

export interface ProductColor {
  readonly id: string;
  readonly name: string;
  readonly hex: string;
}

export interface ProductSize {
  readonly id: string;
  readonly label: string;
}

/** Товарный вариант: одна комбинация цвета и размера со своим ID, SKU, ценой и остатком. */
export interface ProductVariant {
  readonly id: string;
  readonly sku: string;
  readonly colorId: string;
  readonly sizeId: string;
  /** Цена в валюте рынка; null — цена для этого рынка неизвестна, продавать нельзя. */
  readonly price: Money | null;
  readonly compareAtPrice: Money | null;
  readonly inventory: Inventory;
}

export interface CategoryRef {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
}

export interface ProductSpec {
  readonly label: string;
  readonly value: string;
}

export interface SizeChart {
  readonly columns: readonly string[];
  readonly rows: ReadonlyArray<{ readonly sizeId: string; readonly values: readonly string[] }>;
  readonly note: string | null;
}

/** Облегчённое представление товара для списков и карточек. */
export interface ProductSummary {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly category: CategoryRef;
  /** Минимальная цена среди доступных к продаже вариантов в валюте рынка. */
  readonly price: Money | null;
  readonly compareAtPrice: Money | null;
  readonly images: readonly ProductImage[];
  readonly colors: readonly ProductColor[];
  readonly isNew: boolean;
  readonly stockStatus: StockStatus;
  /** Быстрое добавление с карточки: размеры первого доступного цвета. */
  readonly quickAdd: QuickAddOptions | null;
  /** Нейтральный фон под изображением (пока фото загружается или отсутствует). */
  readonly tone: string;
}

export interface QuickAddOptions {
  readonly colorId: string;
  readonly colorName: string;
  readonly sizes: ReadonlyArray<{
    readonly variantId: string;
    readonly sizeId: string;
    readonly label: string;
    readonly available: number;
  }>;
}

export interface Product extends ProductSummary {
  readonly sku: string;
  readonly description: string;
  readonly type: { readonly id: string; readonly name: string };
  readonly material: { readonly id: string; readonly name: string };
  readonly composition: string | null;
  readonly care: string | null;
  readonly specs: readonly ProductSpec[];
  readonly sizes: readonly ProductSize[];
  readonly variants: readonly ProductVariant[];
  readonly sizeChart: SizeChart | null;
  readonly createdAt: string;
}
