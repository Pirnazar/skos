import type { Repositories } from "@/domain/contracts/repositories";
import { DataSourceError } from "@/domain/errors";
import type { RequestContext } from "@/domain/models/common";
import {
  cartValidationDto,
  categoryDto,
  checkoutPreviewDto,
  orderDto,
  paymentMethodDto,
  productDto,
  productListDto,
  productSummaryDto,
  searchSuggestionsDto,
  shippingMethodDto,
} from "../api/dto/schemas";
import { wardrobeCatalogDto, wardrobeSettingsDto } from "../api/dto/wardrobe";
import { mapWardrobeCatalog, mapWardrobeSettings } from "../mappers/wardrobe";
import { mapCategory, mapProduct, mapProductList, mapProductSummary, mapSearchSuggestions } from "../mappers/catalog";
import {
  mapCartValidation,
  mapCheckoutPreview,
  mapOrder,
  mapPaymentMethod,
  mapShippingMethod,
} from "../mappers/commerce";
import { cumulativePagination } from "../pagination";
import * as backend from "./mock-backend";

/**
 * Mock-адаптеры: реализуют те же контракты, что и HTTP-адаптеры.
 * Ответы mock-бэкенда проходят через Zod-схемы контракта и общие мапперы —
 * так mock гарантированно совпадает с форматом будущего API.
 */

async function simulate(ctx: RequestContext, latencyMs: number): Promise<void> {
  if (ctx.signal?.aborted) throw new DataSourceError("aborted", "Request aborted");
  if (latencyMs <= 0) return;
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, latencyMs);
    ctx.signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        reject(new DataSourceError("aborted", "Request aborted"));
      },
      { once: true },
    );
  });
}

export function createMockRepositories(options: { latencyMs: number }): Repositories {
  const wait = (ctx: RequestContext) => simulate(ctx, options.latencyMs);

  return {
    products: {
      async list(query, ctx) {
        await wait(ctx);
        const { page, pageSize } = cumulativePagination(query);
        const dto = productListDto.parse(backend.listProducts(query, ctx.locale, ctx.market, page, pageSize));
        return { ...mapProductList(dto), page: query.page, pageSize: query.pageSize };
      },
      async getBySlug(slug, ctx) {
        await wait(ctx);
        const dto = backend.getProductBySlug(slug, ctx.locale, ctx.market);
        return dto ? mapProduct(productDto.parse(dto)) : null;
      },
      async getByIds(ids, ctx) {
        await wait(ctx);
        return backend
          .getProductsByIds(ids, ctx.locale, ctx.market)
          .map((dto) => mapProductSummary(productSummaryDto.parse(dto)));
      },
      async getRelated(productId, ctx, limit = 4) {
        await wait(ctx);
        return backend
          .getRelated(productId, ctx.locale, ctx.market, limit)
          .map((dto) => mapProductSummary(productSummaryDto.parse(dto)));
      },
      async getCollection(collection, ctx, limit = 8) {
        await wait(ctx);
        return backend
          .getCollection(collection, ctx.locale, ctx.market, limit)
          .map((dto) => mapProductSummary(productSummaryDto.parse(dto)));
      },
      async searchSuggestions(query, ctx) {
        await wait(ctx);
        return mapSearchSuggestions(searchSuggestionsDto.parse(backend.searchSuggestions(query, ctx.locale, ctx.market)));
      },
    },
    categories: {
      async list(ctx) {
        await wait(ctx);
        return backend.listCategories(ctx.locale).map((dto) => mapCategory(categoryDto.parse(dto)));
      },
    },
    cart: {
      async validate(lines, ctx) {
        await wait(ctx);
        return mapCartValidation(cartValidationDto.parse(backend.validateCart(lines, ctx.locale, ctx.market)));
      },
    },
    checkout: {
      async getShippingMethods(ctx) {
        await wait(ctx);
        return backend.shippingMethods(ctx.locale, ctx.market).map((dto) => mapShippingMethod(shippingMethodDto.parse(dto)));
      },
      async getPaymentMethods(ctx) {
        await wait(ctx);
        return backend.paymentMethods(ctx.locale, ctx.market).map((dto) => mapPaymentMethod(paymentMethodDto.parse(dto)));
      },
      async preview(request, ctx) {
        await wait(ctx);
        return mapCheckoutPreview(checkoutPreviewDto.parse(backend.previewCheckout(request, ctx.locale, ctx.market)));
      },
    },
    orders: {
      async submit(request, ctx) {
        await wait(ctx);
        return mapOrder(orderDto.parse(backend.submitOrder(request, ctx.locale, ctx.market)));
      },
      async getById(id) {
        const dto = backend.getOrder(id);
        return dto ? mapOrder(orderDto.parse(dto)) : null;
      },
    },
    customers: {
      async getMe() {
        throw new DataSourceError("not_implemented", "Customer accounts require backend authentication");
      },
      async listOrders() {
        throw new DataSourceError("not_implemented", "Customer accounts require backend authentication");
      },
      async getOrder() {
        throw new DataSourceError("not_implemented", "Customer accounts require backend authentication");
      },
      async listAddresses() {
        throw new DataSourceError("not_implemented", "Customer accounts require backend authentication");
      },
    },
    wardrobe: {
      async getSettings() {
        return mapWardrobeSettings(wardrobeSettingsDto.parse(backend.wardrobeSettings()));
      },
      async listCatalog(query, ctx) {
        await wait(ctx);
        return mapWardrobeCatalog(wardrobeCatalogDto.parse(backend.listWardrobeCatalog(query, ctx.locale, ctx.market)));
      },
    },
  };
}
