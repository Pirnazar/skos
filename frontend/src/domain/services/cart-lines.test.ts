import { describe, expect, it } from "vitest";
import type { CartItem } from "../models/cart";
import { addLine, changeLineVariant, normalizeLines, setLineQuantity, totalQuantity } from "./cart-lines";

const line = (variantId: string, quantity: number, productId = "p01"): CartItem => ({ variantId, productId, quantity, addedAt: 1 });

describe("addLine", () => {
  it("повторное добавление того же варианта увеличивает количество, а не создаёт дубликат", () => {
    const first = addLine([], { variantId: "p01-ecru-M", productId: "p01", quantity: 1, available: 6 });
    const second = addLine(first.items, { variantId: "p01-ecru-M", productId: "p01", quantity: 2, available: 6 });
    expect(second.items).toHaveLength(1);
    expect(second.items[0]?.quantity).toBe(3);
    expect(second.outcome).toBe("merged");
  });

  it("другой размер того же товара — отдельная позиция", () => {
    let items = addLine([], { variantId: "p01-ecru-M", productId: "p01", quantity: 1, available: 6 }).items;
    items = addLine(items, { variantId: "p01-ecru-L", productId: "p01", quantity: 1, available: 3 }).items;
    expect(items.map((i) => i.variantId)).toEqual(["p01-ecru-M", "p01-ecru-L"]);
  });

  it("другой цвет того же размера — отдельная позиция", () => {
    let items = addLine([], { variantId: "p01-ecru-M", productId: "p01", quantity: 1, available: 6 }).items;
    items = addLine(items, { variantId: "p01-sand-M", productId: "p01", quantity: 1, available: 3 }).items;
    expect(items).toHaveLength(2);
    expect(totalQuantity(items)).toBe(2);
  });

  it("ограничивает количество остатком", () => {
    const result = addLine([line("v", 2)], { variantId: "v", productId: "p01", quantity: 5, available: 3 });
    expect(result.quantity).toBe(3);
    expect(result.added).toBe(1);
    expect(result.outcome).toBe("limited");
  });

  it("не добавляет вариант без остатка или если в корзине уже весь остаток", () => {
    expect(addLine([], { variantId: "v", productId: "p", quantity: 1, available: 0 }).outcome).toBe("rejected");
    const full = addLine([line("v", 3)], { variantId: "v", productId: "p01", quantity: 1, available: 3 });
    expect(full.outcome).toBe("rejected");
    expect(full.items[0]?.quantity).toBe(3);
  });
});

describe("setLineQuantity", () => {
  it("держит количество в пределах 1…остаток", () => {
    expect(setLineQuantity([line("v", 2)], "v", 10, 4)[0]?.quantity).toBe(4);
    expect(setLineQuantity([line("v", 2)], "v", 0, 4)[0]?.quantity).toBe(1);
  });
});

describe("changeLineVariant (смена размера в корзине)", () => {
  it("проверяет остаток нового размера", () => {
    const result = changeLineVariant([line("p01-ecru-M", 3)], "p01-ecru-M", "p01-ecru-XL", 2);
    expect(result.outcome).toBe("limited");
    expect(result.items).toEqual([{ ...line("p01-ecru-XL", 2) }]);
  });

  it("не меняет на размер без остатка", () => {
    const result = changeLineVariant([line("p01-ecru-M", 1)], "p01-ecru-M", "p01-ecru-XXL", 0);
    expect(result.outcome).toBe("rejected");
    expect(result.items[0]?.variantId).toBe("p01-ecru-M");
  });

  it("объединяет с уже существующей позицией нового размера", () => {
    const result = changeLineVariant([line("a", 1), line("b", 2)], "a", "b", 10);
    expect(result.outcome).toBe("merged");
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({ variantId: "b", quantity: 3 });
  });
});

describe("normalizeLines", () => {
  it("объединяет дубликаты из старого хранилища и отбрасывает мусор", () => {
    const items = normalizeLines([line("a", 1), line("a", 2), line("b", 0), { ...line("", 1) }]);
    expect(items).toEqual([{ ...line("a", 3) }]);
  });
});
