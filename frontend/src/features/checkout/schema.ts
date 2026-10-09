import { z } from "zod";
import { isMarketCode, type MarketCode } from "@/domain/models/common";
import type { CartLineInput } from "@/domain/models/cart";
import type { CheckoutDraft } from "@/domain/models/checkout";
import { normalizePhone, type MarketConfig } from "@/config/markets";

/**
 * Схема формы оформления заказа. Сообщения — коды ошибок (ключи checkout.errors в словаре),
 * поэтому одна схема работает и в браузере (React Hook Form), и на сервере (mock-бэкенд / BFF).
 */
export type CheckoutErrorCode =
  | "firstName"
  | "lastName"
  | "nameTooLong"
  | "phone"
  | "email"
  | "emailRequired"
  | "region"
  | "city"
  | "address"
  | "postalCode"
  | "shipping"
  | "payment"
  | "consentPersonalData"
  | "consentTerms"
  | "comment"
  | "required";

export interface CheckoutSchemaOptions {
  readonly market: MarketConfig;
  /** Требует ли способ доставки адрес. Неизвестный способ — считаем, что требует. */
  readonly requiresAddress: (shippingMethodId: string) => boolean;
}

const nameField = (code: CheckoutErrorCode) =>
  z.string().trim().min(1, { error: code }).max(60, { error: "nameTooLong" });

export function createCheckoutSchema({ market, requiresAddress }: CheckoutSchemaOptions) {
  return z
    .object({
      firstName: nameField("firstName"),
      lastName: nameField("lastName"),
      phone: z
        .string()
        .trim()
        .refine((value) => normalizePhone(value, market) !== null, { error: "phone" }),
      email: z.string().trim().max(254, { error: "email" }),
      country: z.string().refine((v): v is MarketCode => isMarketCode(v) && v === market.code, { error: "required" }),
      region: z.string().refine((v) => market.regions.includes(v), { error: "region" }),
      city: z.string().trim().max(120, { error: "nameTooLong" }),
      addressLine: z.string().trim().max(250, { error: "nameTooLong" }),
      postalCode: z.string().trim().max(12, { error: "postalCode" }),
      comment: z.string().trim().max(500, { error: "comment" }),
      shippingMethodId: z.string().min(1, { error: "shipping" }),
      paymentMethodId: z.string().min(1, { error: "payment" }),
      consentPersonalData: z.boolean().refine((v) => v, { error: "consentPersonalData" }),
      consentTerms: z.boolean().refine((v) => v, { error: "consentTerms" }),
      consentMarketing: z.boolean(),
    })
    .superRefine((values, ctx) => {
      // Email: проверяем формат всегда, обязательность — по правилам рынка.
      if (values.email === "") {
        if (market.checkout.emailRequired) ctx.addIssue({ code: "custom", path: ["email"], message: "emailRequired" });
      } else if (!z.email().safeParse(values.email).success) {
        ctx.addIssue({ code: "custom", path: ["email"], message: "email" });
      }

      if (!values.shippingMethodId || !requiresAddress(values.shippingMethodId)) return;
      if (values.city.length < 2) ctx.addIssue({ code: "custom", path: ["city"], message: "city" });
      if (values.addressLine.length < 5) ctx.addIssue({ code: "custom", path: ["addressLine"], message: "address" });
      if (market.checkout.postalCodeRequired) {
        const pattern = market.checkout.postalCodePattern ? new RegExp(market.checkout.postalCodePattern) : null;
        if (!values.postalCode || (pattern && !pattern.test(values.postalCode))) {
          ctx.addIssue({ code: "custom", path: ["postalCode"], message: "postalCode" });
        }
      } else if (values.postalCode && market.checkout.postalCodePattern) {
        if (!new RegExp(market.checkout.postalCodePattern).test(values.postalCode)) {
          ctx.addIssue({ code: "custom", path: ["postalCode"], message: "postalCode" });
        }
      }
    });
}

export type CheckoutFormValues = z.input<ReturnType<typeof createCheckoutSchema>>;

export function emptyCheckoutValues(market: MarketConfig): CheckoutFormValues {
  return {
    firstName: "",
    lastName: "",
    phone: "",
    email: "",
    country: market.code,
    region: "",
    city: "",
    addressLine: "",
    postalCode: "",
    comment: "",
    shippingMethodId: "",
    paymentMethodId: "",
    consentPersonalData: false,
    consentTerms: false,
    consentMarketing: false,
  };
}

/** Валидные значения формы → черновик заказа для API. Телефон нормализуется в E.164. */
export function toCheckoutDraft(
  values: CheckoutFormValues,
  lines: readonly CartLineInput[],
  market: MarketConfig,
  requiresAddress: boolean,
): CheckoutDraft {
  return {
    lines: lines.map((l) => ({ variantId: l.variantId, quantity: l.quantity })),
    contact: {
      firstName: values.firstName.trim(),
      lastName: values.lastName.trim(),
      phone: normalizePhone(values.phone, market) ?? values.phone.trim(),
      email: values.email.trim(),
    },
    address: {
      country: market.code,
      region: values.region,
      city: requiresAddress ? values.city.trim() : "",
      addressLine: requiresAddress ? values.addressLine.trim() : "",
      postalCode: requiresAddress ? values.postalCode.trim() : "",
    },
    shippingMethodId: values.shippingMethodId,
    paymentMethodId: values.paymentMethodId,
    comment: values.comment.trim(),
    consents: {
      personalData: values.consentPersonalData,
      terms: values.consentTerms,
      marketing: values.consentMarketing,
    },
  };
}

/** Серверная схема черновика заказа (тело POST /orders). */
export const checkoutDraftSchema = z.object({
  lines: z.array(z.object({ variantId: z.string().min(1), quantity: z.number().int().min(1).max(99) })).min(1).max(50),
  contact: z.object({
    firstName: z.string(),
    lastName: z.string(),
    phone: z.string(),
    email: z.string(),
  }),
  address: z.object({
    country: z.string(),
    region: z.string(),
    city: z.string(),
    addressLine: z.string(),
    postalCode: z.string(),
  }),
  shippingMethodId: z.string(),
  paymentMethodId: z.string(),
  comment: z.string(),
  consents: z.object({ personalData: z.boolean(), terms: z.boolean(), marketing: z.boolean() }),
});

/** Черновик → значения формы (для повторной серверной проверки той же схемой). */
export function draftToFormValues(draft: CheckoutDraft): CheckoutFormValues {
  return {
    firstName: draft.contact.firstName,
    lastName: draft.contact.lastName,
    phone: draft.contact.phone,
    email: draft.contact.email,
    country: draft.address.country,
    region: draft.address.region,
    city: draft.address.city,
    addressLine: draft.address.addressLine,
    postalCode: draft.address.postalCode,
    comment: draft.comment,
    shippingMethodId: draft.shippingMethodId,
    paymentMethodId: draft.paymentMethodId,
    consentPersonalData: draft.consents.personalData,
    consentTerms: draft.consents.terms,
    consentMarketing: draft.consents.marketing,
  };
}
