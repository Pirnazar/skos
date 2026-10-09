import { describe, expect, it } from "vitest";
import { DataSourceError } from "@/domain/errors";
import type { RequestContext } from "@/domain/models/common";
import { parseCatalogQuery } from "@/features/catalog/url-state";
import { createMockRepositories } from "./adapters";

const repos = createMockRepositories({ latencyMs: 0 });
const tm: RequestContext = { locale: "ru", market: "TM" };
const ru: RequestContext = { locale: "ru", market: "RU" };

describe("mock-репозитории (через схемы контракта и мапперы)", () => {
  it("каталог содержит 16 демо-товаров и все категории", async () => {
    const result = await repos.products.list(parseCatalogQuery({ page: "2" }, "TMT"), tm);
    expect(result.total).toBe(16);
    expect(result.items).toHaveLength(16);
    expect((await repos.categories.list(tm)).map((c) => c.slug)).toEqual([
      "suits", "shirts", "polo", "trousers", "knitwear", "outerwear", "accessories",
    ]);
  });

  it("каждый вариант имеет свой ID и остаток", async () => {
    const product = await repos.products.getBySlug("polo-iz-trikotazhnogo-khlopka", tm);
    expect(product).not.toBeNull();
    const ids = product!.variants.map((v) => v.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(product!.variants.find((v) => v.id === "p01-ecru-XXL")?.inventory.available).toBe(0);
    expect(product!.variants.find((v) => v.id === "p01-white-S")).toBeUndefined();
  });

  it("цена отсутствует, если не задана в валюте рынка (без конвертации)", async () => {
    const suit = await repos.products.getBySlug("kostyum-iz-shersti", ru);
    expect(suit?.price).toBeNull();
    const polo = await repos.products.getBySlug("polo-iz-trikotazhnogo-khlopka", ru);
    expect(polo?.price).toEqual({ amount: 499_000, currency: "RUB" });
  });

  it("валидация корзины ограничивает количество остатком и объединяет дубликаты", async () => {
    const result = await repos.cart.validate(
      [
        { variantId: "p01-ecru-L", quantity: 2 },
        { variantId: "p01-ecru-L", quantity: 2 },
        { variantId: "p01-ecru-XXL", quantity: 1 },
        { variantId: "nope", quantity: 1 },
      ],
      tm,
    );
    expect(result.lines).toHaveLength(3);
    expect(result.lines[0]).toMatchObject({ status: "quantity_adjusted", quantity: 3, requestedQuantity: 4 });
    expect(result.lines[1]?.status).toBe("out_of_stock");
    expect(result.lines[2]?.status).toBe("not_found");
    expect(result.subtotal).toEqual({ amount: 105_000, currency: "TMT" });
    expect(result.isCheckoutReady).toBe(false);
  });

  it("оформление демо-заказа: email сохраняется, повтор по ключу идемпотентности не создаёт второй заказ", async () => {
    const draft = {
      lines: [{ variantId: "p03-green-M", quantity: 2 }],
      contact: { firstName: "Мерген", lastName: "Атаев", phone: "+99365123456", email: "mergen@example.com" },
      address: { country: "TM" as const, region: "ag", city: "Ашхабад", addressLine: "ул. Примерная, 10", postalCode: "" },
      shippingMethodId: "courier",
      paymentMethodId: "cash",
      comment: "",
      consents: { personalData: true, terms: true, marketing: false },
    };
    const order = await repos.orders.submit({ draft, idempotencyKey: "key-1" }, tm);
    expect(order.isDemo).toBe(true);
    expect(order.number).toMatch(/^DEMO-\d{6}$/);
    expect(order.recipient.email).toBe("mergen@example.com");
    expect(order.total).toEqual({ amount: 78_000, currency: "TMT" });
    expect(order.shipping).toBeNull();
    const again = await repos.orders.submit({ draft, idempotencyKey: "key-1" }, tm);
    expect(again.id).toBe(order.id);
    expect(await repos.orders.getById(order.id, tm)).toMatchObject({ number: order.number });
  });

  it("недоступный способ оплаты и неверный email отклоняются на сервере", async () => {
    const draft = {
      lines: [{ variantId: "p03-green-M", quantity: 1 }],
      contact: { firstName: "A", lastName: "B", phone: "+99365123456", email: "broken@" },
      address: { country: "TM" as const, region: "ag", city: "Ашхабад", addressLine: "ул. Примерная, 10", postalCode: "" },
      shippingMethodId: "courier",
      paymentMethodId: "online",
      comment: "",
      consents: { personalData: true, terms: true, marketing: false },
    };
    const error = await repos.orders.submit({ draft, idempotencyKey: "key-2" }, tm).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(DataSourceError);
    expect((error as DataSourceError).kind).toBe("validation");
    expect((error as DataSourceError).fieldErrors).toMatchObject({ email: ["email"], paymentMethodId: ["payment"] });
  });

  it("личный кабинет без backend явно недоступен", async () => {
    await expect(repos.customers.getMe(tm)).rejects.toMatchObject({ kind: "not_implemented" });
  });
});
