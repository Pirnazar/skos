import type { Money } from "./money";
import type { ProductImage } from "./product";

/**
 * Позиция корзины на клиенте. Уникальна по variantId (цвет + размер), а не по productId.
 * Цены, названия и остатки здесь не хранятся — они приходят из CartValidationService.
 */
export interface CartItem {
  readonly variantId: string;
  readonly productId: string;
  readonly quantity: number;
  readonly addedAt: number;
}

/** Минимальные данные, отправляемые на валидацию и в заказ. */
export interface CartLineInput {
  readonly variantId: string;
  readonly quantity: number;
}

export type CartLineStatus =
  | "ok"
  /** Запрошено больше, чем есть: quantity уменьшено до доступного остатка. */
  | "quantity_adjusted"
  | "out_of_stock"
  /** Цена в валюте текущего рынка неизвестна. */
  | "price_unavailable"
  /** Вариант больше не существует. */
  | "not_found";

export interface CartLineAlternative {
  readonly variantId: string;
  readonly sizeId: string;
  readonly sizeLabel: string;
  readonly available: number;
}

export interface ValidatedCartLine {
  readonly variantId: string;
  readonly productId: string | null;
  readonly requestedQuantity: number;
  /** Количество, которое можно оформить (≤ остатка). */
  readonly quantity: number;
  readonly available: number;
  readonly status: CartLineStatus;
  readonly product: {
    readonly slug: string;
    readonly name: string;
    readonly sku: string;
    readonly image: ProductImage | null;
    readonly tone: string;
    readonly colorName: string;
    readonly sizeLabel: string;
  } | null;
  readonly unitPrice: Money | null;
  readonly lineTotal: Money | null;
  /** Другие размеры того же цвета — для смены размера прямо в корзине. */
  readonly alternatives: readonly CartLineAlternative[];
}

export interface CartValidationResult {
  readonly lines: readonly ValidatedCartLine[];
  readonly subtotal: Money | null;
  readonly itemCount: number;
  /** Можно ли переходить к оформлению: все позиции в наличии и с ценой. */
  readonly isCheckoutReady: boolean;
  readonly validatedAt: string;
}
