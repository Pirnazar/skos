import type { RequestContext } from "../models/common";
import type {
  CatalogQuery,
  Category,
  ProductCollection,
  ProductListResult,
  SearchSuggestions,
} from "../models/catalog";
import type { Product, ProductSummary } from "../models/product";
import type { CartLineInput, CartValidationResult } from "../models/cart";
import type { CheckoutPreview, CheckoutPreviewRequest, PaymentMethod, ShippingMethod } from "../models/checkout";
import type { Order, SubmitOrderRequest } from "../models/order";
import type { Customer, CustomerAddress, CustomerOrderSummary } from "../models/customer";
import type { WardrobeCatalogPage, WardrobeCatalogQuery, WardrobeSettings } from "../models/wardrobe";

/**
 * Контракты источника данных. Страницы и компоненты знают только эти интерфейсы.
 * Реализации: infrastructure/mock/adapters (демо) и infrastructure/api/adapters (REST).
 * Все методы бросают DataSourceError при ошибке; «не найдено» для одиночных сущностей — null.
 */

export interface ProductRepository {
  list(query: CatalogQuery, ctx: RequestContext): Promise<ProductListResult>;
  getBySlug(slug: string, ctx: RequestContext): Promise<Product | null>;
  /** Актуальные данные по списку ID (избранное). Отсутствующие товары просто не возвращаются. */
  getByIds(ids: readonly string[], ctx: RequestContext): Promise<ProductSummary[]>;
  getRelated(productId: string, ctx: RequestContext, limit?: number): Promise<ProductSummary[]>;
  getCollection(collection: ProductCollection, ctx: RequestContext, limit?: number): Promise<ProductSummary[]>;
  searchSuggestions(query: string, ctx: RequestContext): Promise<SearchSuggestions>;
}

export interface CategoryRepository {
  list(ctx: RequestContext): Promise<Category[]>;
}

/** Повторная валидация корзины: актуальные цены, остатки, существование вариантов. */
export interface CartValidationService {
  validate(lines: readonly CartLineInput[], ctx: RequestContext): Promise<CartValidationResult>;
}

export interface CheckoutRepository {
  getShippingMethods(ctx: RequestContext): Promise<ShippingMethod[]>;
  getPaymentMethods(ctx: RequestContext): Promise<PaymentMethod[]>;
  preview(request: CheckoutPreviewRequest, ctx: RequestContext): Promise<CheckoutPreview>;
}

export interface OrderRepository {
  submit(request: SubmitOrderRequest, ctx: RequestContext): Promise<Order>;
  getById(id: string, ctx: RequestContext): Promise<Order | null>;
}

/** Личный кабинет. Без backend авторизации все методы бросают DataSourceError("not_implemented"). */
export interface CustomerRepository {
  getMe(ctx: RequestContext): Promise<Customer | null>;
  listOrders(ctx: RequestContext): Promise<CustomerOrderSummary[]>;
  getOrder(id: string, ctx: RequestContext): Promise<Order | null>;
  listAddresses(ctx: RequestContext): Promise<CustomerAddress[]>;
}

/**
 * Публичная часть примерочной: товары каталога с ролями и правила AI-примерки.
 * Фото, примерки и образы покупателя идут через BFF /api/virtual-wardrobe с токеном из httpOnly cookie.
 */
export interface WardrobeRepository {
  getSettings(ctx: RequestContext): Promise<WardrobeSettings>;
  listCatalog(query: WardrobeCatalogQuery, ctx: RequestContext): Promise<WardrobeCatalogPage>;
}

export interface Repositories {
  readonly products: ProductRepository;
  readonly categories: CategoryRepository;
  readonly cart: CartValidationService;
  readonly checkout: CheckoutRepository;
  readonly orders: OrderRepository;
  readonly customers: CustomerRepository;
  readonly wardrobe: WardrobeRepository;
}
