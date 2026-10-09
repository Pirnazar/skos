import type { CatalogQuery } from "@/domain/models/catalog";

/**
 * Движок каталога mock-бэкенда: фильтрация, сортировка, фасеты, поиск.
 * В API-режиме это делает backend; здесь — эталонное поведение для разработки и тестов.
 *
 * Фильтры цвета и размера применяются на уровне ВАРИАНТА: товар подходит, только если у него
 * есть вариант нужного цвета И нужного размера (и в наличии, если выбран размер или «в наличии»).
 */

export interface IndexVariant {
  readonly colorId: string;
  readonly sizeId: string;
  readonly available: number;
}

export interface IndexRow {
  readonly id: string;
  readonly categoryId: string;
  readonly materialId: string;
  readonly isNew: boolean;
  readonly popularity: number;
  readonly createdAt: string;
  /** Цена «от» в валюте рынка, минорные единицы; null — цена неизвестна. */
  readonly price: number | null;
  readonly variants: readonly IndexVariant[];
  /** Нормализованный текст для поиска. */
  readonly haystack: readonly string[];
}

export function normalizeText(text: string): string {
  return text
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/[^\p{L}\p{N}\s-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function tokenize(text: string): string[] {
  return normalizeText(text)
    .split(/[\s-]+/)
    .filter((t) => t.length > 0);
}

function commonPrefix(a: string, b: string): number {
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  return i;
}

/** Слово совпадает с токеном запроса по префиксу с допуском на окончание (рубашка ≈ рубашки). */
export function tokenMatches(token: string, word: string): boolean {
  if (word.startsWith(token)) return true;
  if (token.length < 5) return false;
  const lcp = commonPrefix(token, word);
  return lcp >= 4 && lcp >= token.length - 2;
}

export function matchesSearch(row: Pick<IndexRow, "haystack">, query: string): boolean {
  const tokens = tokenize(query);
  if (tokens.length === 0) return true;
  return tokens.every((token) => row.haystack.some((word) => tokenMatches(token, word)));
}

type FacetKey = "category" | "size" | "color" | "material" | "price";

function variantMatches(v: IndexVariant, q: CatalogQuery, ignore: FacetKey | null): boolean {
  const sizes = ignore === "size" ? [] : q.sizes;
  const colors = ignore === "color" ? [] : q.colors;
  if (colors.length > 0 && !colors.includes(v.colorId)) return false;
  if (sizes.length > 0 && !sizes.includes(v.sizeId)) return false;
  if ((sizes.length > 0 || q.inStock) && v.available <= 0) return false;
  return true;
}

function rowMatches(row: IndexRow, q: CatalogQuery, ignore: FacetKey | null): boolean {
  if (q.q && !matchesSearch(row, q.q)) return false;
  if (q.onlyNew && !row.isNew) return false;
  if (ignore !== "category" && q.categories.length > 0 && !q.categories.includes(row.categoryId)) return false;
  if (ignore !== "material" && q.materials.length > 0 && !q.materials.includes(row.materialId)) return false;
  if (ignore !== "price" && (q.priceMin !== null || q.priceMax !== null)) {
    if (row.price === null) return false;
    if (q.priceMin !== null && row.price < q.priceMin) return false;
    if (q.priceMax !== null && row.price > q.priceMax) return false;
  }
  const needsVariant = q.inStock || (ignore !== "size" && q.sizes.length > 0) || (ignore !== "color" && q.colors.length > 0);
  if (needsVariant && !row.variants.some((v) => variantMatches(v, q, ignore))) return false;
  return true;
}

export function filterRows(rows: readonly IndexRow[], q: CatalogQuery): IndexRow[] {
  return rows.filter((row) => rowMatches(row, q, null));
}

function byPriceNullLast(a: IndexRow, b: IndexRow, dir: 1 | -1): number {
  if (a.price === null && b.price === null) return 0;
  if (a.price === null) return 1;
  if (b.price === null) return -1;
  return (a.price - b.price) * dir;
}

export function sortRows(rows: readonly IndexRow[], sort: CatalogQuery["sort"]): IndexRow[] {
  const copy = [...rows];
  copy.sort((a, b) => {
    let result = 0;
    if (sort === "popular") result = a.popularity - b.popularity;
    else if (sort === "new") result = b.createdAt.localeCompare(a.createdAt);
    else if (sort === "price_asc") result = byPriceNullLast(a, b, 1);
    else result = byPriceNullLast(a, b, -1);
    return result !== 0 ? result : a.id.localeCompare(b.id);
  });
  return copy;
}

export interface RawFacets {
  readonly categories: ReadonlyMap<string, number>;
  readonly materials: ReadonlyMap<string, number>;
  readonly colors: ReadonlyMap<string, number>;
  readonly sizes: ReadonlyMap<string, number>;
  readonly price: { readonly min: number; readonly max: number } | null;
}

function increment(map: Map<string, number>, key: string): void {
  map.set(key, (map.get(key) ?? 0) + 1);
}

/** Счётчики фасетов: каждая группа считается с учётом всех фильтров, кроме собственного. */
export function computeFacets(rows: readonly IndexRow[], q: CatalogQuery): RawFacets {
  const categories = new Map<string, number>();
  const materials = new Map<string, number>();
  const colors = new Map<string, number>();
  const sizes = new Map<string, number>();
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;

  for (const row of rows) {
    if (rowMatches(row, q, "category")) increment(categories, row.categoryId);
    if (rowMatches(row, q, "material")) increment(materials, row.materialId);
    if (rowMatches(row, q, "color")) {
      const seen = new Set(row.variants.filter((v) => variantMatches(v, q, "color")).map((v) => v.colorId));
      seen.forEach((c) => increment(colors, c));
    }
    if (rowMatches(row, q, "size")) {
      const seen = new Set(
        row.variants.filter((v) => variantMatches(v, q, "size") && v.available > 0).map((v) => v.sizeId),
      );
      seen.forEach((s) => increment(sizes, s));
    }
    if (row.price !== null && rowMatches(row, q, "price")) {
      min = Math.min(min, row.price);
      max = Math.max(max, row.price);
    }
  }

  return {
    categories,
    materials,
    colors,
    sizes,
    price: Number.isFinite(min) ? { min, max } : null,
  };
}

/** Стандартная постраничная выдача, как в REST-контракте: page начинается с 1. */
export function paginate<T>(items: readonly T[], page: number, pageSize: number): T[] {
  const start = (Math.max(1, page) - 1) * pageSize;
  return items.slice(start, start + pageSize);
}
