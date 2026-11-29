import { z } from "zod";
import type { Repositories } from "@/domain/contracts/repositories";
import { DataSourceError } from "@/domain/errors";
import type { RequestContext } from "@/domain/models/common";
import type { CatalogQuery, ProductCollection } from "@/domain/models/catalog";
import type { HttpClient, QueryValue } from "./http-client";
import {
  cartValidationDto,
  categoryDto,
  checkoutPreviewDto,
  customerAddressDto,
  customerDto,
  customerOrderSummaryDto,
  orderDto,
  paymentMethodDto,
  productDto,
  productListDto,
  productSummaryDto,
  searchSuggestionsDto,
  shippingMethodDto,
} from "./dto/schemas";
import { wardrobeCatalogDto, wardrobeSettingsDto } from "./dto/wardrobe";
import { mapWardrobeCatalog, mapWardrobeSettings } from "../mappers/wardrobe";
import { mapCategory, mapProduct, mapProductList, mapProductSummary, mapSearchSuggestions } from "../mappers/catalog";
import {
  mapCartValidation,
  mapCheckoutPreview,
  mapCustomer,
  mapCustomerAddress,
  mapCustomerOrderSummary,
  mapOrder,
  mapPaymentMethod,
  mapShippingMethod,
} from "../mappers/commerce";
import { cumulativePagination } from "../pagination";

/**
 * HTTP-адаптеры: реализация контрактов поверх REST API (API_CONTRACT.md в корне репозитория).
 * При подключении backend меняются в первую очередь пути, параметры и DTO-мапперы здесь.
 */

/** Кэш каталожных GET-запросов в Next.js Data Cache (секунды). */
const CATALOG_REVALIDATE = 60;

function contextQuery(ctx: RequestContext): Record<string, QueryValue> {
  return { locale: ctx.locale, market: ctx.market };
}

function contextHeaders(ctx: RequestContext): Record<string, string> {
  return { "Accept-Language": ctx.locale, "X-Market": ctx.market };
}

export function catalogQueryParams(query: CatalogQuery): Record<string, QueryValue> {
  const { page, pageSize } = cumulativePagination(query);
  return {
    q: query.q || undefined,
    category: query.categories,
    size: query.sizes,
    color: query.colors,
    material: query.materials,
    price_min: query.priceMin ?? undefined,
    price_max: query.priceMax ?? undefined,
    in_stock: query.inStock ? true : undefined,
    new: query.onlyNew ? true : undefined,
    sort: query.sort,
    page,
    page_size: pageSize,
  };
}

const COLLECTION_PARAMS: Readonly<Record<ProductCollection, Record<string, QueryValue>>> = {
  new: { new: true, sort: "new" },
  popular: { sort: "popular" },
  recommended: { collection: "recommended", sort: "popular" },
};

export function createHttpRepositories(http: HttpClient): Repositories {
  const get = <T>(path: string, ctx: RequestContext, schema: z.ZodType<T>, query: Record<string, QueryValue> = {}, cacheable = true) =>
    http.request<T>(path, {
      query: { ...contextQuery(ctx), ...query },
      headers: contextHeaders(ctx),
      signal: ctx.signal,
      accessToken: ctx.accessToken,
      schema,
      ...(cacheable ? { next: { revalidate: CATALOG_REVALIDATE, tags: ["skos-catalog"] } } : { cache: "no-store" as const }),
    });

  const post = <T>(path: string, ctx: RequestContext, schema: z.ZodType<T>, body: unknown, headers: Record<string, string> = {}) =>
    http.request<T>(path, {
      method: "POST",
      query: contextQuery(ctx),
      headers: { ...contextHeaders(ctx), ...headers },
      body,
      signal: ctx.signal,
      accessToken: ctx.accessToken,
      schema,
      cache: "no-store",
    });

  const requireAuth = (ctx: RequestContext) => {
    if (!ctx.accessToken) throw new DataSourceError("unauthorized", "Customer is not authenticated", { status: 401 });
  };

  return {
    products: {
      async list(query, ctx) {
        const dto = await get("storefront/products", ctx, productListDto, catalogQueryParams(query));
        return { ...mapProductList(dto), page: query.page, pageSize: query.pageSize };
      },
      async getBySlug(slug, ctx) {
        const dto = await http.request(`storefront/products/${encodeURIComponent(slug)}`, {
          query: contextQuery(ctx),
          headers: contextHeaders(ctx),
          signal: ctx.signal,
          schema: productDto,
          nullOn404: true,
          next: { revalidate: CATALOG_REVALIDATE, tags: ["skos-catalog"] },
        });
        return dto ? mapProduct(dto) : null;
      },
      async getByIds(ids, ctx) {
        if (ids.length === 0) return [];
        const dto = await get("storefront/products", ctx, productListDto, { ids: ids.slice(0, 96), page_size: Math.min(ids.length, 96) }, false);
        return dto.items.map(mapProductSummary);
      },
      async getRelated(productId, ctx, limit = 4) {
        const items = await get(`storefront/products/${encodeURIComponent(productId)}/related`, ctx, z.array(productSummaryDto), { limit });
        return items.map(mapProductSummary);
      },
      async getCollection(collection, ctx, limit = 8) {
        const dto = await get("storefront/products", ctx, productListDto, { ...COLLECTION_PARAMS[collection], page: 1, page_size: limit });
        return dto.items.map(mapProductSummary);
      },
      async searchSuggestions(query, ctx) {
        return mapSearchSuggestions(await get("storefront/search/suggestions", ctx, searchSuggestionsDto, { q: query }, false));
      },
    },
    categories: {
      async list(ctx) {
        return (await get("storefront/categories", ctx, z.array(categoryDto))).map(mapCategory);
      },
    },
    cart: {
      async validate(lines, ctx) {
        return mapCartValidation(await post("storefront/cart/validate", ctx, cartValidationDto, { lines }));
      },
    },
    checkout: {
      async getShippingMethods(ctx) {
        return (await get("storefront/shipping-methods", ctx, z.array(shippingMethodDto), {}, false)).map(mapShippingMethod);
      },
      async getPaymentMethods(ctx) {
        return (await get("storefront/payment-methods", ctx, z.array(paymentMethodDto), {}, false)).map(mapPaymentMethod);
      },
      async preview(request, ctx) {
        return mapCheckoutPreview(await post("storefront/checkout/preview", ctx, checkoutPreviewDto, request));
      },
    },
    orders: {
      async submit(request, ctx) {
        const dto = await post("storefront/orders", ctx, orderDto, request.draft, { "Idempotency-Key": request.idempotencyKey });
        return mapOrder(dto);
      },
      async getById(id, ctx) {
        const dto = await http.request(`storefront/orders/${encodeURIComponent(id)}`, {
          query: contextQuery(ctx),
          headers: contextHeaders(ctx),
          signal: ctx.signal,
          accessToken: ctx.accessToken,
          schema: orderDto,
          nullOn404: true,
          cache: "no-store",
        });
        return dto ? mapOrder(dto) : null;
      },
    },
    customers: {
      async getMe(ctx) {
        requireAuth(ctx);
        const dto = await http.request("me", { headers: contextHeaders(ctx), signal: ctx.signal, accessToken: ctx.accessToken, schema: customerDto, nullOn404: true, cache: "no-store" });
        return dto ? mapCustomer(dto) : null;
      },
      async listOrders(ctx) {
        requireAuth(ctx);
        return (await get("me/orders", ctx, z.array(customerOrderSummaryDto), {}, false)).map(mapCustomerOrderSummary);
      },
      async getOrder(id, ctx) {
        requireAuth(ctx);
        const dto = await http.request(`me/orders/${encodeURIComponent(id)}`, { headers: contextHeaders(ctx), signal: ctx.signal, accessToken: ctx.accessToken, schema: orderDto, nullOn404: true, cache: "no-store" });
        return dto ? mapOrder(dto) : null;
      },
      async listAddresses(ctx) {
        requireAuth(ctx);
        return (await get("me/addresses", ctx, z.array(customerAddressDto), {}, false)).map(mapCustomerAddress);
      },
    },
    wardrobe: {
      async getSettings(ctx) {
        return mapWardrobeSettings(
          await http.request("public/virtual-wardrobe/settings", {
            headers: contextHeaders(ctx),
            signal: ctx.signal,
            schema: wardrobeSettingsDto,
            next: { revalidate: 30, tags: ["skos-wardrobe-settings"] },
          }),
        );
      },
      async listCatalog(query, ctx) {
        const dto = await get("public/virtual-wardrobe/catalog", ctx, wardrobeCatalogDto, {
          role: query.roles,
          ids: query.productIds && query.productIds.length > 0 ? query.productIds.slice(0, 48) : undefined,
          page: query.page,
          page_size: query.pageSize,
        });
        return mapWardrobeCatalog(dto);
      },
    },
  };
}
