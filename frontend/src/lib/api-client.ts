"use client";

import { DataSourceError, isDataSourceError } from "@/domain/errors";
import type { Locale } from "@/domain/models/common";
import type { CartLineInput, CartValidationResult } from "@/domain/models/cart";
import type { ProductSummary } from "@/domain/models/product";
import type { SearchSuggestions } from "@/domain/models/catalog";
import type { CheckoutPreview, CheckoutPreviewRequest } from "@/domain/models/checkout";
import type { Order, SubmitOrderRequest } from "@/domain/models/order";
import { createHttpClient, type HttpClient } from "@/infrastructure/api/http-client";

/**
 * Клиент браузера → BFF (Next.js Route Handlers в /api). Браузер никогда не обращается к backend
 * напрямую: URL, ключи и будущие токены остаются на сервере. Рынок передаётся cookie, язык — параметром.
 */
let client: HttpClient | null = null;

function bff(): HttpClient {
  if (!client) {
    client = createHttpClient({ baseUrl: `${window.location.origin}/api/`, timeoutMs: 15_000, retries: 1 });
  }
  return client;
}

export function isDataSourceErrorLike(error: unknown): error is DataSourceError {
  return isDataSourceError(error);
}

export const storefrontApi = {
  productsByIds(ids: readonly string[], locale: Locale, signal?: AbortSignal) {
    return bff().request<ProductSummary[]>("products", { query: { ids, locale }, signal });
  },
  validateCart(lines: readonly CartLineInput[], locale: Locale, signal?: AbortSignal) {
    return bff().request<CartValidationResult>("cart/validate", { method: "POST", query: { locale }, body: { lines }, signal });
  },
  previewCheckout(request: CheckoutPreviewRequest, locale: Locale, signal?: AbortSignal) {
    return bff().request<CheckoutPreview>("checkout/preview", { method: "POST", query: { locale }, body: request, signal });
  },
  submitOrder(request: SubmitOrderRequest, locale: Locale) {
    return bff().request<Order>("orders", {
      method: "POST",
      query: { locale },
      body: request.draft,
      headers: { "Idempotency-Key": request.idempotencyKey },
    });
  },
  searchSuggestions(q: string, locale: Locale, signal?: AbortSignal) {
    return bff().request<SearchSuggestions>("search/suggestions", { query: { q, locale }, signal });
  },
};

export { DataSourceError };
