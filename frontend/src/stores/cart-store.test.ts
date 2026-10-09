import { beforeEach, describe, expect, it } from "vitest";
import { CART_STORAGE_KEY, parsePersistedCart, useCartStore } from "./cart-store";

describe("cart store", () => {
  beforeEach(() => {
    useCartStore.setState({ items: [], hydrated: true });
  });

  it("добавление одинакового варианта не создаёт дубликат", () => {
    const { add } = useCartStore.getState();
    add({ variantId: "p01-ecru-M", productId: "p01", quantity: 1, available: 6 });
    add({ variantId: "p01-ecru-M", productId: "p01", quantity: 1, available: 6 });
    expect(useCartStore.getState().items).toHaveLength(1);
    expect(useCartStore.getState().items[0]?.quantity).toBe(2);
  });

  it("сохраняет в localStorage только идентификаторы и количество", () => {
    useCartStore.getState().add({ variantId: "p01-ecru-M", productId: "p01", quantity: 1, available: 6 });
    const raw = JSON.parse(window.localStorage.getItem(CART_STORAGE_KEY) ?? "{}") as { version: number; state: { items: object[] } };
    expect(raw.version).toBe(1);
    expect(Object.keys(raw.state.items[0] ?? {}).sort()).toEqual(["addedAt", "productId", "quantity", "variantId"]);
  });

  it("безопасно восстанавливает повреждённые данные", () => {
    expect(parsePersistedCart("garbage")).toEqual([]);
    expect(
      parsePersistedCart({
        items: [
          { variantId: "a", productId: "p", quantity: 2, addedAt: 1 },
          { variantId: "a", productId: "p", quantity: 1, addedAt: 2 },
          { variantId: "b", productId: "p", quantity: -3 },
          { price: 100 },
        ],
      }),
    ).toEqual([{ variantId: "a", productId: "p", quantity: 3, addedAt: 1 }]);
  });

  it("применяет результат валидации: уменьшает количество до остатка", () => {
    useCartStore.setState({ items: [{ variantId: "v", productId: "p", quantity: 5, addedAt: 1 }] });
    useCartStore.getState().applyValidation([
      {
        variantId: "v",
        productId: "p",
        requestedQuantity: 5,
        quantity: 2,
        available: 2,
        status: "quantity_adjusted",
        product: null,
        unitPrice: null,
        lineTotal: null,
        alternatives: [],
      },
    ]);
    expect(useCartStore.getState().items[0]?.quantity).toBe(2);
  });

  it("удаление с возможностью вернуть позицию на место", () => {
    useCartStore.setState({
      items: [
        { variantId: "a", productId: "p", quantity: 1, addedAt: 1 },
        { variantId: "b", productId: "p", quantity: 1, addedAt: 2 },
      ],
    });
    const removed = useCartStore.getState().remove("a");
    expect(useCartStore.getState().items.map((i) => i.variantId)).toEqual(["b"]);
    useCartStore.getState().restore(removed!.item, removed!.index);
    expect(useCartStore.getState().items.map((i) => i.variantId)).toEqual(["a", "b"]);
  });
});
