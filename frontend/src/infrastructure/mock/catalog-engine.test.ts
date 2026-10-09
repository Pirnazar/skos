import { describe, expect, it } from "vitest";
import type { CatalogQuery } from "@/domain/models/catalog";
import { computeFacets, filterRows, matchesSearch, sortRows, tokenize, type IndexRow } from "./catalog-engine";

const baseQuery: CatalogQuery = {
  q: "",
  categories: [],
  sizes: [],
  colors: [],
  materials: [],
  priceMin: null,
  priceMax: null,
  inStock: false,
  onlyNew: false,
  sort: "popular",
  page: 1,
  pageSize: 12,
};

const row = (patch: Partial<IndexRow> & Pick<IndexRow, "id">): IndexRow => ({
  categoryId: "shirts",
  materialId: "cotton",
  isNew: false,
  popularity: 1,
  createdAt: "2026-01-01",
  price: 10_000,
  variants: [],
  haystack: [],
  ...patch,
});

const rows: IndexRow[] = [
  row({
    id: "a",
    popularity: 2,
    price: 39_000,
    createdAt: "2026-09-01",
    isNew: true,
    variants: [
      { colorId: "green", sizeId: "M", available: 0 },
      { colorId: "white", sizeId: "M", available: 3 },
    ],
    haystack: tokenize("Рубашка из льна лён льнян"),
    materialId: "linen",
  }),
  row({
    id: "b",
    popularity: 1,
    price: 42_000,
    createdAt: "2026-05-01",
    variants: [{ colorId: "green", sizeId: "M", available: 5 }],
    haystack: tokenize("Рубашка оксфорд"),
  }),
  row({ id: "c", popularity: 3, price: null, categoryId: "suits", variants: [{ colorId: "navy", sizeId: "48", available: 1 }] }),
  row({ id: "d", popularity: 4, price: 19_000, categoryId: "polo", variants: [{ colorId: "white", sizeId: "L", available: 0 }] }),
];

describe("фильтрация каталога", () => {
  it("цвет и размер проверяются на уровне одного варианта", () => {
    // У товара «a» есть зелёный (нет M в наличии) и белый M — зелёный M в наличии только у «b».
    const result = filterRows(rows, { ...baseQuery, colors: ["green"], sizes: ["M"] });
    expect(result.map((r) => r.id)).toEqual(["b"]);
  });

  it("«только в наличии» убирает распроданные товары", () => {
    expect(filterRows(rows, { ...baseQuery, inStock: true }).map((r) => r.id)).toEqual(["a", "b", "c"]);
  });

  it("фильтр цены исключает товары без цены в валюте рынка", () => {
    const result = filterRows(rows, { ...baseQuery, priceMin: 20_000, priceMax: 40_000 });
    expect(result.map((r) => r.id)).toEqual(["a"]);
  });

  it("категория и материал", () => {
    expect(filterRows(rows, { ...baseQuery, categories: ["shirts"], materials: ["linen"] }).map((r) => r.id)).toEqual(["a"]);
  });

  it("поиск по названию с учётом окончаний и синонимов материала", () => {
    expect(matchesSearch(rows[0]!, "льняная рубашка")).toBe(true);
    expect(matchesSearch(rows[0]!, "рубашки")).toBe(true);
    expect(matchesSearch(rows[1]!, "льняная")).toBe(false);
  });
});

describe("сортировка", () => {
  it("по популярности, новизне и цене (без цены — в конце)", () => {
    expect(sortRows(rows, "popular").map((r) => r.id)).toEqual(["b", "a", "c", "d"]);
    expect(sortRows(rows, "new")[0]?.id).toBe("a");
    expect(sortRows(rows, "price_asc").map((r) => r.id)).toEqual(["d", "a", "b", "c"]);
    expect(sortRows(rows, "price_desc").map((r) => r.id)).toEqual(["b", "a", "d", "c"]);
  });
});

describe("фасеты", () => {
  it("каждая группа считается без собственного фильтра", () => {
    const facets = computeFacets(rows, { ...baseQuery, categories: ["shirts"] });
    expect(facets.categories.get("shirts")).toBe(2);
    expect(facets.categories.get("suits")).toBe(1);
    expect(facets.colors.get("green")).toBe(2);
    expect(facets.sizes.get("M")).toBe(2);
    expect(facets.price).toEqual({ min: 39_000, max: 42_000 });
  });
});
