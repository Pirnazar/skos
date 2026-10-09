import { SORT_OPTIONS, type CatalogQuery, type CatalogSort } from "@/domain/models/catalog";
import { CURRENCY_MINOR_DIGITS, type CurrencyCode } from "@/domain/models/money";

/**
 * Состояние каталога ↔ URL query parameters.
 * Пример: /ru/catalog?category=shirts&size=M,L&sort=price_asc&price_min=300
 * Цены в URL — целые основные единицы валюты рынка (удобно читать и делиться ссылкой).
 */

export const CATALOG_PAGE_SIZE = 12;
export const MAX_CATALOG_PAGE = 8;
const MAX_VALUES = 20;
const VALUE_PATTERN = /^[a-z0-9_-]{1,40}$/i;

export type SearchParamsInput = URLSearchParams | Readonly<Record<string, string | string[] | undefined>>;

function read(params: SearchParamsInput, key: string): string | undefined {
  if (params instanceof URLSearchParams) return params.get(key) ?? undefined;
  const value = params[key];
  return Array.isArray(value) ? value[0] : value;
}

function readList(params: SearchParamsInput, key: string): string[] {
  const raw = params instanceof URLSearchParams ? params.getAll(key) : ([] as string[]).concat(params[key] ?? []);
  const values = raw.flatMap((v) => v.split(",")).map((v) => v.trim()).filter((v) => VALUE_PATTERN.test(v));
  return [...new Set(values)].slice(0, MAX_VALUES);
}

function readPositiveInt(params: SearchParamsInput, key: string, max: number): number | null {
  const raw = read(params, key);
  if (!raw || !/^\d{1,9}$/.test(raw)) return null;
  const value = Number(raw);
  return value >= 0 && value <= max ? value : null;
}

function isSort(value: unknown): value is CatalogSort {
  return typeof value === "string" && (SORT_OPTIONS as readonly string[]).includes(value);
}

export function parseCatalogQuery(params: SearchParamsInput, currency: CurrencyCode): CatalogQuery {
  const factor = 10 ** CURRENCY_MINOR_DIGITS[currency];
  const priceMinMajor = readPositiveInt(params, "price_min", 10_000_000);
  const priceMaxMajor = readPositiveInt(params, "price_max", 10_000_000);
  const sort = read(params, "sort");
  const page = readPositiveInt(params, "page", MAX_CATALOG_PAGE);
  return {
    q: (read(params, "q") ?? "").trim().slice(0, 100),
    categories: readList(params, "category"),
    sizes: readList(params, "size"),
    colors: readList(params, "color"),
    materials: readList(params, "material"),
    priceMin: priceMinMajor === null ? null : priceMinMajor * factor,
    priceMax: priceMaxMajor === null ? null : priceMaxMajor * factor,
    inStock: read(params, "in_stock") === "1",
    onlyNew: read(params, "new") === "1",
    sort: isSort(sort) ? sort : "popular",
    page: page && page > 0 ? page : 1,
    pageSize: CATALOG_PAGE_SIZE,
  };
}

/** Поля, которыми управляет UI каталога. Цены — в основных единицах. */
export interface CatalogUrlState {
  q?: string;
  categories?: readonly string[];
  sizes?: readonly string[];
  colors?: readonly string[];
  materials?: readonly string[];
  priceMin?: number | null;
  priceMax?: number | null;
  inStock?: boolean;
  onlyNew?: boolean;
  sort?: CatalogSort;
  page?: number;
}

export function queryToUrlState(query: CatalogQuery, currency: CurrencyCode): CatalogUrlState {
  const factor = 10 ** CURRENCY_MINOR_DIGITS[currency];
  return {
    q: query.q,
    categories: query.categories,
    sizes: query.sizes,
    colors: query.colors,
    materials: query.materials,
    priceMin: query.priceMin === null ? null : Math.floor(query.priceMin / factor),
    priceMax: query.priceMax === null ? null : Math.floor(query.priceMax / factor),
    inStock: query.inStock,
    onlyNew: query.onlyNew,
    sort: query.sort,
    page: query.page,
  };
}

/** Сериализация в стабильном порядке; значения по умолчанию в URL не попадают. */
export function serializeCatalogState(state: CatalogUrlState): URLSearchParams {
  const params = new URLSearchParams();
  const list = (key: string, values?: readonly string[]) => {
    if (values && values.length > 0) params.set(key, [...values].join(","));
  };
  if (state.q) params.set("q", state.q);
  list("category", state.categories);
  list("size", state.sizes);
  list("color", state.colors);
  list("material", state.materials);
  if (state.priceMin !== undefined && state.priceMin !== null) params.set("price_min", String(state.priceMin));
  if (state.priceMax !== undefined && state.priceMax !== null) params.set("price_max", String(state.priceMax));
  if (state.inStock) params.set("in_stock", "1");
  if (state.onlyNew) params.set("new", "1");
  if (state.sort && state.sort !== "popular") params.set("sort", state.sort);
  if (state.page && state.page > 1) params.set("page", String(state.page));
  return params;
}

export function catalogHref(basePath: string, state: CatalogUrlState): string {
  const qs = serializeCatalogState(state).toString();
  return qs ? `${basePath}?${qs}` : basePath;
}

export function hasActiveFilters(query: CatalogQuery): boolean {
  return (
    query.q !== "" ||
    query.categories.length > 0 ||
    query.sizes.length > 0 ||
    query.colors.length > 0 ||
    query.materials.length > 0 ||
    query.priceMin !== null ||
    query.priceMax !== null ||
    query.inStock ||
    query.onlyNew
  );
}
