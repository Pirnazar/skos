import type { MarketCode } from "./common";
import type { Money } from "./money";
import type { CartLineInput, CartValidationResult } from "./cart";

/** Способ доставки — приходит из конфигурации магазина / backend, не из UI. */
export interface ShippingMethod {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly requiresAddress: boolean;
  /** null — стоимость рассчитывается магазином (тарифы не утверждены / зависят от адреса). */
  readonly price: Money | null;
  /** false — способ ещё не подключён: показывается, но выбрать нельзя. */
  readonly isAvailable: boolean;
  readonly unavailableReason: string | null;
}

export interface PaymentMethod {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly kind: "cash_on_delivery" | "card_on_delivery" | "online";
  readonly isAvailable: boolean;
  readonly unavailableReason: string | null;
}

export interface CheckoutContact {
  readonly firstName: string;
  readonly lastName: string;
  readonly phone: string;
  readonly email: string;
}

export interface CheckoutAddress {
  readonly country: MarketCode;
  readonly region: string;
  readonly city: string;
  readonly addressLine: string;
  readonly postalCode: string;
}

export interface CheckoutConsents {
  readonly personalData: boolean;
  readonly terms: boolean;
  readonly marketing: boolean;
}

/** Черновик оформления. Живёт только в памяти формы — не сохраняется в localStorage. */
export interface CheckoutDraft {
  readonly lines: readonly CartLineInput[];
  readonly contact: CheckoutContact;
  readonly address: CheckoutAddress;
  readonly shippingMethodId: string;
  readonly paymentMethodId: string;
  readonly comment: string;
  readonly consents: CheckoutConsents;
}

export interface CheckoutPreviewRequest {
  readonly lines: readonly CartLineInput[];
  readonly shippingMethodId: string | null;
  readonly region: string | null;
}

export interface CheckoutPreview {
  readonly cart: CartValidationResult;
  readonly subtotal: Money | null;
  /** null — доставка рассчитывается магазином после подтверждения. */
  readonly shipping: Money | null;
  readonly shippingIsFinal: boolean;
  /** Сумма к оплате без учёта нерассчитанной доставки. */
  readonly total: Money | null;
}
