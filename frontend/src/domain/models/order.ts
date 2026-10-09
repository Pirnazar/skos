import type { MarketCode } from "./common";
import type { Money } from "./money";
import type { CheckoutDraft } from "./checkout";

export type OrderStatus =
  /** Заказ принят backend и ожидает подтверждения магазином. */
  | "pending_confirmation"
  | "confirmed"
  | "cancelled"
  | "failed";

export interface OrderItem {
  readonly variantId: string;
  readonly productId: string;
  readonly slug: string;
  readonly name: string;
  readonly sku: string;
  readonly colorName: string;
  readonly sizeLabel: string;
  readonly quantity: number;
  readonly unitPrice: Money;
  readonly lineTotal: Money;
  readonly imageUrl: string | null;
}

export interface Order {
  readonly id: string;
  /** Номер для покупателя. В демо-режиме начинается с DEMO-. */
  readonly number: string;
  readonly status: OrderStatus;
  /** Явный признак демонстрационного заказа: не отправлен магазину и не оплачен. */
  readonly isDemo: boolean;
  readonly market: MarketCode;
  readonly createdAt: string;
  readonly items: readonly OrderItem[];
  readonly subtotal: Money;
  readonly shipping: Money | null;
  readonly total: Money;
  readonly shippingMethodTitle: string;
  readonly paymentMethodTitle: string;
  readonly recipient: {
    readonly name: string;
    readonly phone: string;
    readonly email: string;
    readonly addressSummary: string;
  };
}

export interface SubmitOrderRequest {
  readonly draft: CheckoutDraft;
  /** Ключ идемпотентности: повторная отправка той же формы не создаёт второй заказ. */
  readonly idempotencyKey: string;
}
