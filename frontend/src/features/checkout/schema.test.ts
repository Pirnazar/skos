import { describe, expect, it } from "vitest";
import { MARKETS, normalizePhone } from "@/config/markets";
import { createCheckoutSchema, emptyCheckoutValues, toCheckoutDraft, type CheckoutFormValues } from "./schema";

const requiresAddress = (id: string) => id !== "pickup";
const tm = createCheckoutSchema({ market: MARKETS.TM, requiresAddress });
const ru = createCheckoutSchema({ market: MARKETS.RU, requiresAddress });

const valid: CheckoutFormValues = {
  ...emptyCheckoutValues(MARKETS.TM),
  firstName: "Мерген",
  lastName: "Атаев",
  phone: "+993 65 12 34 56",
  email: "mergen@example.com",
  region: "ag",
  city: "Ашхабад",
  addressLine: "ул. Примерная, 10, кв. 5",
  shippingMethodId: "courier",
  paymentMethodId: "cash",
  consentPersonalData: true,
  consentTerms: true,
};

function errorsOf(result: ReturnType<typeof tm.safeParse>): Record<string, string> {
  if (result.success) return {};
  return Object.fromEntries(result.error.issues.map((i) => [String(i.path[0]), i.message]));
}

describe("валидация checkout", () => {
  it("принимает корректную форму", () => {
    expect(tm.safeParse(valid).success).toBe(true);
  });

  it("проверяет формат email, даже если он необязателен", () => {
    expect(errorsOf(tm.safeParse({ ...valid, email: "mergen@" }))).toMatchObject({ email: "email" });
    expect(errorsOf(tm.safeParse({ ...valid, email: "not an email" }))).toMatchObject({ email: "email" });
    expect(tm.safeParse({ ...valid, email: "" }).success).toBe(true);
  });

  it("email обязателен для рынка РФ", () => {
    const ruValues = { ...valid, country: "RU", region: "msk", phone: "8 916 123-45-67", postalCode: "101000", email: "", paymentMethodId: "card_on_delivery" };
    expect(errorsOf(ru.safeParse(ruValues))).toMatchObject({ email: "emailRequired" });
    expect(ru.safeParse({ ...ruValues, email: "ivan@example.ru" }).success).toBe(true);
  });

  it("проверяет телефон по маске рынка", () => {
    expect(errorsOf(tm.safeParse({ ...valid, phone: "12345" }))).toMatchObject({ phone: "phone" });
    expect(normalizePhone("65 12 34 56", MARKETS.TM)).toBe("+99365123456");
    expect(normalizePhone("8 (916) 123-45-67", MARKETS.RU)).toBe("+79161234567");
  });

  it("адрес обязателен только для доставки с адресом", () => {
    const pickup = { ...valid, shippingMethodId: "pickup", city: "", addressLine: "" };
    expect(tm.safeParse(pickup).success).toBe(true);
    expect(errorsOf(tm.safeParse({ ...valid, addressLine: "" }))).toMatchObject({ addressLine: "address" });
  });

  it("требует обязательные согласия", () => {
    const errors = errorsOf(tm.safeParse({ ...valid, consentPersonalData: false, consentTerms: false }));
    expect(errors).toMatchObject({ consentPersonalData: "consentPersonalData", consentTerms: "consentTerms" });
  });

  it("не принимает регион другого рынка", () => {
    expect(errorsOf(tm.safeParse({ ...valid, region: "msk" }))).toMatchObject({ region: "region" });
  });

  it("черновик сохраняет email и нормализует телефон", () => {
    const draft = toCheckoutDraft(valid, [{ variantId: "p01-ecru-M", quantity: 1 }], MARKETS.TM, true);
    expect(draft.contact.email).toBe("mergen@example.com");
    expect(draft.contact.phone).toBe("+99365123456");
    expect(draft.address.addressLine).toBe("ул. Примерная, 10, кв. 5");
  });
});
