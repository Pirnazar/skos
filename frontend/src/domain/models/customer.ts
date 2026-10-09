import type { MarketCode } from "./common";
import type { Order } from "./order";

/** Будущий личный кабинет. Сейчас backend авторизации нет — модели нужны для контракта. */
export interface Customer {
  readonly id: string;
  readonly firstName: string;
  readonly lastName: string;
  readonly email: string;
  readonly phone: string;
  readonly marketingConsent: boolean;
}

export interface CustomerAddress {
  readonly id: string;
  readonly label: string;
  readonly country: MarketCode;
  readonly region: string;
  readonly city: string;
  readonly addressLine: string;
  readonly postalCode: string;
  readonly isDefault: boolean;
}

export type CustomerOrderSummary = Pick<Order, "id" | "number" | "status" | "createdAt" | "total"> & {
  readonly itemCount: number;
};
