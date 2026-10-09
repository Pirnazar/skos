import { describe, expect, it } from "vitest";
import { parseCatalogQuery, queryToUrlState, serializeCatalogState } from "./url-state";

describe("состояние каталога в URL", () => {
  it("разбирает параметры из примера ТЗ", () => {
    const q = parseCatalogQuery(new URLSearchParams("category=shirts&size=M&sort=price_asc"), "TMT");
    expect(q.categories).toEqual(["shirts"]);
    expect(q.sizes).toEqual(["M"]);
    expect(q.sort).toBe("price_asc");
    expect(q.page).toBe(1);
  });

  it("цены в URL — основные единицы, в запросе — минорные", () => {
    const q = parseCatalogQuery({ price_min: "300", price_max: "1000" }, "TMT");
    expect(q.priceMin).toBe(30_000);
    expect(q.priceMax).toBe(100_000);
    expect(queryToUrlState(q, "TMT")).toMatchObject({ priceMin: 300, priceMax: 1000 });
  });

  it("игнорирует мусор и неизвестную сортировку", () => {
    const q = parseCatalogQuery({ size: "M,<script>,L", sort: "drop", page: "-1", price_min: "1e9" }, "RUB");
    expect(q.sizes).toEqual(["M", "L"]);
    expect(q.sort).toBe("popular");
    expect(q.page).toBe(1);
    expect(q.priceMin).toBeNull();
  });

  it("сериализация обратима и не пишет значения по умолчанию", () => {
    const params = serializeCatalogState({ categories: ["polo"], sizes: ["M", "L"], sort: "popular", page: 1, inStock: true });
    expect(params.toString()).toBe("category=polo&size=M%2CL&in_stock=1");
    const again = parseCatalogQuery(params, "TMT");
    expect(again.sizes).toEqual(["M", "L"]);
    expect(again.inStock).toBe(true);
  });
});
