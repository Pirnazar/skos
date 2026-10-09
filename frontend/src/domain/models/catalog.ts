import type { Money } from "./money";
import type { Page } from "./common";
import type { ProductSummary } from "./product";

export interface Category {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly productCount: number;
  readonly image: { readonly url: string; readonly alt: string; readonly isDemo: boolean } | null;
  readonly tone: string;
}

export const SORT_OPTIONS = ["popular", "new", "price_asc", "price_desc"] as const;
export type CatalogSort = (typeof SORT_OPTIONS)[number];

/** Нормализованный запрос каталога — одинаковый для mock и REST. */
export interface CatalogQuery {
  readonly q: string;
  readonly categories: readonly string[];
  readonly sizes: readonly string[];
  readonly colors: readonly string[];
  readonly materials: readonly string[];
  /** Минорные единицы валюты рынка. */
  readonly priceMin: number | null;
  readonly priceMax: number | null;
  readonly inStock: boolean;
  readonly onlyNew: boolean;
  readonly sort: CatalogSort;
  /** Страница «Показать ещё»: выдаётся page * pageSize первых товаров. */
  readonly page: number;
  readonly pageSize: number;
}

export interface FacetOption {
  readonly value: string;
  readonly label: string;
  readonly count: number;
  readonly hex?: string;
  readonly group?: string;
}

export interface CatalogFacets {
  readonly categories: readonly FacetOption[];
  readonly sizes: readonly FacetOption[];
  readonly colors: readonly FacetOption[];
  readonly materials: readonly FacetOption[];
  readonly price: { readonly min: Money; readonly max: Money } | null;
}

export interface ProductListResult extends Page<ProductSummary> {
  readonly facets: CatalogFacets;
}

export interface SearchSuggestions {
  readonly query: string;
  readonly products: readonly ProductSummary[];
  readonly categories: ReadonlyArray<{ readonly slug: string; readonly name: string; readonly count: number }>;
  readonly total: number;
}

export type ProductCollection = "new" | "popular" | "recommended";
