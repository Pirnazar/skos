import type { Locale, MarketCode } from "@/domain/models/common";
import type { CatalogQuery, ProductCollection } from "@/domain/models/catalog";
import type { CartLineInput } from "@/domain/models/cart";
import type { CheckoutPreviewRequest } from "@/domain/models/checkout";
import type { SubmitOrderRequest } from "@/domain/models/order";
import type { WardrobeCatalogQuery, WardrobeRole } from "@/domain/models/wardrobe";
import { DataSourceError } from "@/domain/errors";
import { MARKETS } from "@/config/markets";
import { createCheckoutSchema, draftToFormValues } from "@/features/checkout/schema";
import { getDictionary } from "@/i18n/dictionaries";
import type {
  CartValidationDto,
  CategoryDto,
  ImageDto,
  MoneyDto,
  OrderDto,
  ProductDto,
  ProductListDto,
  ProductSummaryDto,
  SearchSuggestionsDto,
  VariantDto,
} from "../api/dto/schemas";
import {
  CATEGORIES,
  COLORS,
  DEMO_PHOTOS,
  MATERIALS,
  ONE_SIZE_LABEL,
  TYPES,
  demoPhotoUrl,
  sizeGroupOf,
  type CategoryId,
  type ColorId,
  type L10n,
} from "./data/dictionaries";
import { SEED_PRODUCTS, SIZE_CHARTS, type SeedProduct } from "./data/products";
import { SEED_PAYMENT, SEED_SHIPPING } from "./data/checkout";
import { computeFacets, filterRows, matchesSearch, paginate, sortRows, tokenize, type IndexRow } from "./catalog-engine";

/**
 * Mock-бэкенд: ведёт себя как будущий REST API и возвращает DTO контракта.
 * Используется только mock-адаптерами на сервере (BFF / Server Components).
 */

const MATERIAL_KEYWORDS: Readonly<Record<string, readonly string[]>> = {
  linen: ["льнян", "лен", "лён", "линен", "zygyr"],
  cotton: ["хлопок", "хлопков", "pagta"],
  wool: ["шерст", "ýüň"],
  viscose: ["вискоз", "wiskoza"],
  leather: ["кожа", "кожан", "deri"],
  synthetic: ["синтет", "полиэстер", "sintetika"],
};

function t(text: L10n, locale: Locale): string {
  return text[locale];
}

function currencyOf(market: MarketCode) {
  return MARKETS[market].currency;
}

function moneyDtoOf(majorByCurrency: SeedProduct["price"] | undefined, market: MarketCode): MoneyDto | null {
  const currency = currencyOf(market);
  const major = majorByCurrency?.[currency];
  if (major === undefined) return null;
  return { amount: major * 100, currency };
}

function sizeLabel(sizeId: string, locale: Locale): string {
  return sizeId === "one" ? t(ONE_SIZE_LABEL, locale) : sizeId;
}

function variantId(product: SeedProduct, color: string, size: string): string {
  return `${product.id}-${color}-${size}`;
}

function variantSku(product: SeedProduct, color: ColorId, size: string): string {
  return `SK-${product.id.toUpperCase()}-${COLORS[color].code}-${size.toUpperCase()}`;
}

function colorIds(product: SeedProduct): ColorId[] {
  return Object.keys(product.stock) as ColorId[];
}

function variantsOf(product: SeedProduct, market: MarketCode): VariantDto[] {
  const price = moneyDtoOf(product.price, market);
  const compareAt = moneyDtoOf(product.compareAtPrice, market);
  return colorIds(product).flatMap((color) =>
    product.sizes.flatMap((size) => {
      const available = product.stock[color]?.[size];
      if (available === undefined) return [];
      return [{
        id: variantId(product, color, size),
        sku: variantSku(product, color, size),
        colorId: color,
        sizeId: size,
        price,
        compareAtPrice: price && compareAt && compareAt.amount > price.amount ? compareAt : null,
        available,
      }];
    }),
  );
}

function imagesOf(product: SeedProduct, locale: Locale, limit?: number): ImageDto[] {
  const name = t(product.name, locale);
  const suffix = locale === "ru" ? "демо-фото" : "demo surat";
  const keys = limit === undefined ? product.photos : product.photos.slice(0, limit);
  return keys.flatMap((key, i) => {
    const dims = DEMO_PHOTOS[key];
    if (!dims) return [];
    return [{ url: demoPhotoUrl(key), alt: `${name} — ${suffix} ${i + 1}`, width: dims.width, height: dims.height, isDemo: true }];
  });
}

function categoryRef(id: CategoryId, locale: Locale) {
  return { id, slug: id, name: t(CATEGORIES[id].name, locale) };
}

function toSummaryDto(product: SeedProduct, locale: Locale, market: MarketCode): ProductSummaryDto {
  return {
    id: product.id,
    slug: product.slug,
    name: t(product.name, locale),
    category: categoryRef(product.category, locale),
    images: imagesOf(product, locale, 2),
    colors: colorIds(product).map((id) => ({ id, name: t(COLORS[id].name, locale), hex: COLORS[id].hex })),
    sizes: product.sizes.map((id) => ({ id, label: sizeLabel(id, locale), group: sizeGroupOf(id) })),
    variants: variantsOf(product, market),
    isNew: product.isNew,
    tone: product.tone,
  };
}

const SPEC_LABELS = {
  sku: { ru: "Артикул", tk: "Artikul" },
  category: { ru: "Категория", tk: "Kategoriýa" },
  type: { ru: "Тип", tk: "Görnüşi" },
  material: { ru: "Материал", tk: "Material" },
  fit: { ru: "Посадка", tk: "Biçüw" },
  country: { ru: "Страна производства", tk: "Öndürilen ýurdy" },
  countryValue: { ru: "Уточняется", tk: "Anyklanýar" },
  chartNote: {
    ru: "Демонстрационные значения в сантиметрах (не утверждённая размерная сетка). Если вы между размерами, выбирайте больший.",
    tk: "Santimetrde görkeziş bahalary (tassyklanan ölçeg tory däl). Iki ölçegiň arasynda bolsaňyz, ulusyny saýlaň.",
  },
} as const satisfies Record<string, L10n>;

function sizeChartOf(product: SeedProduct, locale: Locale): ProductDto["sizeChart"] {
  const group = sizeGroupOf(product.sizes[0] ?? "one");
  if (group !== "top" && group !== "suit" && group !== "jeans") return null;
  const chart = SIZE_CHARTS[group];
  const rows = chart.rows as Readonly<Record<string, readonly string[]>>;
  return {
    columns: [...chart.columns[locale]],
    rows: product.sizes.filter((s) => rows[s]).map((s) => ({ sizeId: s, values: [...(rows[s] ?? [])] })),
    note: t(SPEC_LABELS.chartNote, locale),
  };
}

function toProductDto(product: SeedProduct, locale: Locale, market: MarketCode): ProductDto {
  const summary = toSummaryDto(product, locale, market);
  const sku = `SK-${product.id.toUpperCase()}`;
  const specs = [
    { label: t(SPEC_LABELS.sku, locale), value: sku },
    { label: t(SPEC_LABELS.category, locale), value: summary.category.name },
    { label: t(SPEC_LABELS.type, locale), value: t(TYPES[product.type], locale) },
    { label: t(SPEC_LABELS.material, locale), value: t(MATERIALS[product.material], locale) },
    ...(product.fit ? [{ label: t(SPEC_LABELS.fit, locale), value: t(product.fit, locale) }] : []),
    { label: t(SPEC_LABELS.country, locale), value: t(SPEC_LABELS.countryValue, locale) },
  ];
  return {
    ...summary,
    images: imagesOf(product, locale),
    sku,
    description: t(product.description, locale),
    type: { id: product.type, name: t(TYPES[product.type], locale) },
    material: { id: product.material, name: t(MATERIALS[product.material], locale) },
    composition: t(product.composition, locale),
    care: product.care ? t(product.care, locale) : null,
    specs,
    sizeChart: sizeChartOf(product, locale),
    createdAt: product.createdAt,
  };
}

function displayPrice(product: SeedProduct, market: MarketCode): number | null {
  const major = product.price[currencyOf(market)];
  return major === undefined ? null : major * 100;
}

function indexRow(product: SeedProduct, locale: Locale, market: MarketCode): IndexRow {
  const text = [
    t(product.name, locale),
    t(product.name, locale === "ru" ? "tk" : "ru"),
    t(TYPES[product.type], locale),
    t(CATEGORIES[product.category].name, locale),
    t(MATERIALS[product.material], locale),
    ...(MATERIAL_KEYWORDS[product.material] ?? []),
    ...colorIds(product).map((c) => t(COLORS[c].name, locale)),
    t(product.description, locale),
  ].join(" ");
  return {
    id: product.id,
    categoryId: product.category,
    materialId: product.material,
    isNew: product.isNew,
    popularity: product.popularity,
    createdAt: product.createdAt,
    price: displayPrice(product, market),
    variants: colorIds(product).flatMap((colorId) =>
      product.sizes.flatMap((sizeId) => {
        const available = product.stock[colorId]?.[sizeId];
        return available === undefined ? [] : [{ colorId, sizeId, available }];
      }),
    ),
    haystack: tokenize(text),
  };
}

const BY_ID = new Map(SEED_PRODUCTS.map((p) => [p.id, p]));
const BY_SLUG = new Map(SEED_PRODUCTS.map((p) => [p.slug, p]));

function findVariant(id: string): { product: SeedProduct; color: ColorId; size: string; available: number } | null {
  for (const product of SEED_PRODUCTS) {
    if (!id.startsWith(`${product.id}-`)) continue;
    for (const color of colorIds(product)) {
      for (const size of product.sizes) {
        const available = product.stock[color]?.[size];
        if (available !== undefined && variantId(product, color, size) === id) return { product, color, size, available };
      }
    }
  }
  return null;
}

// ── Каталог ────────────────────────────────────────────────────────────────

export function listProducts(query: CatalogQuery, locale: Locale, market: MarketCode, page: number, pageSize: number): ProductListDto {
  const rows = SEED_PRODUCTS.map((p) => indexRow(p, locale, market));
  const filtered = sortRows(filterRows(rows, query), query.sort);
  const facets = computeFacets(rows, query);
  const currency = currencyOf(market);
  const allSizes = [...new Set(SEED_PRODUCTS.flatMap((p) => p.sizes))];
  const allColors = Object.keys(COLORS) as ColorId[];
  const keepSelected = (selected: readonly string[], value: string, count: number) => count > 0 || selected.includes(value);

  return {
    items: paginate(filtered, page, pageSize).map((row) => toSummaryDto(BY_ID.get(row.id)!, locale, market)),
    page,
    pageSize,
    total: filtered.length,
    facets: {
      categories: (Object.keys(CATEGORIES) as CategoryId[])
        .sort((a, b) => CATEGORIES[a].order - CATEGORIES[b].order)
        .map((id) => ({ value: id, label: t(CATEGORIES[id].name, locale), count: facets.categories.get(id) ?? 0 })),
      sizes: allSizes
        .map((id) => ({ value: id, label: sizeLabel(id, locale), count: facets.sizes.get(id) ?? 0, group: sizeGroupOf(id) }))
        .filter((o) => keepSelected(query.sizes, o.value, o.count)),
      colors: allColors
        .map((id) => ({ value: id, label: t(COLORS[id].name, locale), count: facets.colors.get(id) ?? 0, hex: COLORS[id].hex }))
        .filter((o) => keepSelected(query.colors, o.value, o.count)),
      materials: (Object.keys(MATERIALS) as (keyof typeof MATERIALS)[])
        .map((id) => ({ value: id, label: t(MATERIALS[id], locale), count: facets.materials.get(id) ?? 0 }))
        .filter((o) => keepSelected(query.materials, o.value, o.count)),
      price: facets.price
        ? { min: { amount: facets.price.min, currency }, max: { amount: facets.price.max, currency } }
        : null,
    },
  };
}

export function getProductBySlug(slug: string, locale: Locale, market: MarketCode): ProductDto | null {
  const product = BY_SLUG.get(slug);
  return product ? toProductDto(product, locale, market) : null;
}

export function getProductsByIds(ids: readonly string[], locale: Locale, market: MarketCode): ProductSummaryDto[] {
  return ids.flatMap((id) => {
    const product = BY_ID.get(id);
    return product ? [toSummaryDto(product, locale, market)] : [];
  });
}

export function getRelated(productId: string, locale: Locale, market: MarketCode, limit: number): ProductSummaryDto[] {
  const product = BY_ID.get(productId);
  if (!product) return [];
  const others = SEED_PRODUCTS.filter((p) => p.id !== productId);
  const same = others.filter((p) => p.category === product.category).sort((a, b) => a.popularity - b.popularity);
  const rest = others.filter((p) => p.category !== product.category).sort((a, b) => a.popularity - b.popularity);
  return [...same, ...rest].slice(0, limit).map((p) => toSummaryDto(p, locale, market));
}

export function getCollection(collection: ProductCollection, locale: Locale, market: MarketCode, limit: number): ProductSummaryDto[] {
  let list: SeedProduct[];
  if (collection === "new") list = SEED_PRODUCTS.filter((p) => p.isNew).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  else if (collection === "popular") list = [...SEED_PRODUCTS].sort((a, b) => a.popularity - b.popularity);
  else list = SEED_PRODUCTS.filter((p) => p.recommended).sort((a, b) => a.popularity - b.popularity);
  return list.slice(0, limit).map((p) => toSummaryDto(p, locale, market));
}

export function listCategories(locale: Locale): CategoryDto[] {
  return (Object.keys(CATEGORIES) as CategoryId[])
    .sort((a, b) => CATEGORIES[a].order - CATEGORIES[b].order)
    .map((id) => {
      const category = CATEGORIES[id];
      const photo = category.photo;
      return {
        id,
        slug: id,
        name: t(category.name, locale),
        productCount: SEED_PRODUCTS.filter((p) => p.category === id).length,
        image: photo ? { url: demoPhotoUrl(photo), alt: t(category.name, locale), isDemo: true } : null,
        tone: category.tone,
      };
    });
}

export function searchSuggestions(q: string, locale: Locale, market: MarketCode): SearchSuggestionsDto {
  const query = q.trim().slice(0, 100);
  if (tokenize(query).length === 0) return { query, products: [], categories: [], total: 0 };
  const matched = SEED_PRODUCTS.filter((p) => matchesSearch(indexRow(p, locale, market), query)).sort(
    (a, b) => a.popularity - b.popularity,
  );
  const categories = new Map<CategoryId, number>();
  matched.forEach((p) => categories.set(p.category, (categories.get(p.category) ?? 0) + 1));
  return {
    query,
    products: matched.slice(0, 5).map((p) => toSummaryDto(p, locale, market)),
    categories: [...categories.entries()].map(([id, count]) => ({ slug: id, name: t(CATEGORIES[id].name, locale), count })),
    total: matched.length,
  };
}

// ── Корзина ────────────────────────────────────────────────────────────────

function mergeLines(lines: readonly CartLineInput[]): CartLineInput[] {
  const map = new Map<string, number>();
  for (const line of lines) map.set(line.variantId, (map.get(line.variantId) ?? 0) + line.quantity);
  return [...map.entries()].map(([variantId, quantity]) => ({ variantId, quantity }));
}

export function validateCart(lines: readonly CartLineInput[], locale: Locale, market: MarketCode): CartValidationDto {
  const currency = currencyOf(market);
  const result = mergeLines(lines).map((line): CartValidationDto["lines"][number] => {
    const found = findVariant(line.variantId);
    if (!found) {
      return {
        variantId: line.variantId,
        productId: null,
        requestedQuantity: line.quantity,
        quantity: 0,
        available: 0,
        status: "not_found",
        product: null,
        unitPrice: null,
        lineTotal: null,
        alternatives: [],
      };
    }
    const { product, color, size, available } = found;
    const unitPrice = moneyDtoOf(product.price, market);
    const quantity = Math.min(line.quantity, available);
    const status = !unitPrice
      ? "price_unavailable"
      : available <= 0
        ? "out_of_stock"
        : quantity < line.quantity
          ? "quantity_adjusted"
          : "ok";
    const image = imagesOf(product, locale, 1)[0] ?? null;
    return {
      variantId: line.variantId,
      productId: product.id,
      requestedQuantity: line.quantity,
      quantity: status === "ok" || status === "quantity_adjusted" ? quantity : 0,
      available,
      status,
      product: {
        slug: product.slug,
        name: t(product.name, locale),
        sku: variantSku(product, color, size),
        image,
        tone: product.tone,
        colorName: t(COLORS[color].name, locale),
        sizeLabel: sizeLabel(size, locale),
      },
      unitPrice,
      lineTotal: unitPrice && quantity > 0 ? { amount: unitPrice.amount * quantity, currency } : null,
      alternatives: product.sizes.flatMap((s) => {
        const stock = product.stock[color]?.[s];
        if (stock === undefined || s === size) return [];
        return [{ variantId: variantId(product, color, s), sizeId: s, sizeLabel: sizeLabel(s, locale), available: stock }];
      }),
    };
  });

  const priced = result.filter((l) => l.lineTotal !== null);
  const subtotal = priced.length > 0 ? { amount: priced.reduce((acc, l) => acc + (l.lineTotal?.amount ?? 0), 0), currency } : null;
  return {
    lines: result,
    subtotal,
    itemCount: result.reduce((acc, l) => acc + l.quantity, 0),
    isCheckoutReady: result.length > 0 && result.every((l) => l.status === "ok"),
    validatedAt: new Date().toISOString(),
  };
}

// ── Оформление ─────────────────────────────────────────────────────────────

export function shippingMethods(locale: Locale, market: MarketCode) {
  const currency = currencyOf(market);
  return SEED_SHIPPING[market].map((m) => ({
    id: m.id,
    title: t(m.title, locale),
    description: t(m.description, locale),
    requiresAddress: m.requiresAddress,
    price: m.price === null ? null : { amount: m.price * 100, currency },
    isAvailable: m.isAvailable,
    unavailableReason: m.unavailableReason ? t(m.unavailableReason, locale) : null,
  }));
}

export function paymentMethods(locale: Locale, market: MarketCode) {
  return SEED_PAYMENT[market].map((m) => ({
    id: m.id,
    kind: m.kind,
    title: t(m.title, locale),
    description: t(m.description, locale),
    isAvailable: m.isAvailable,
    unavailableReason: m.unavailableReason ? t(m.unavailableReason, locale) : null,
  }));
}

export function previewCheckout(request: CheckoutPreviewRequest, locale: Locale, market: MarketCode) {
  const cart = validateCart(request.lines, locale, market);
  const method = request.shippingMethodId ? SEED_SHIPPING[market].find((m) => m.id === request.shippingMethodId) : undefined;
  const currency = currencyOf(market);
  const shipping = method && method.isAvailable && method.price !== null ? { amount: method.price * 100, currency } : null;
  const subtotal = cart.subtotal;
  return {
    cart,
    subtotal,
    shipping,
    shippingIsFinal: shipping !== null,
    total: subtotal ? { amount: subtotal.amount + (shipping?.amount ?? 0), currency } : null,
  };
}

interface MockOrderStore {
  orders: Map<string, { dto: OrderDto; expiresAt: number }>;
  idempotency: Map<string, string>;
}

const ORDER_TTL_MS = 2 * 60 * 60 * 1000;
const MAX_ORDERS = 200;

/** Хранилище тестовых заказов в памяти процесса (globalThis — общее для страниц и route handlers). */
function orderStore(): MockOrderStore {
  const g = globalThis as typeof globalThis & { __skosMockOrders?: MockOrderStore };
  g.__skosMockOrders ??= { orders: new Map(), idempotency: new Map() };
  return g.__skosMockOrders;
}

function pruneOrders(store: MockOrderStore): void {
  const now = Date.now();
  for (const [id, entry] of store.orders) if (entry.expiresAt < now) store.orders.delete(id);
  while (store.orders.size > MAX_ORDERS) {
    const oldest = store.orders.keys().next().value;
    if (oldest === undefined) break;
    store.orders.delete(oldest);
  }
}

function randomDigits(length: number): string {
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return Array.from(bytes, (b) => String(b % 10)).join("");
}

export function submitOrder(request: SubmitOrderRequest, locale: Locale, market: MarketCode): OrderDto {
  const store = orderStore();
  pruneOrders(store);

  const existingId = store.idempotency.get(request.idempotencyKey);
  const existing = existingId ? store.orders.get(existingId) : undefined;
  if (existing) return existing.dto;

  const { draft } = request;
  const config = MARKETS[market];
  const shipping = SEED_SHIPPING[market].find((m) => m.id === draft.shippingMethodId);
  const payment = SEED_PAYMENT[market].find((m) => m.id === draft.paymentMethodId);

  const fieldErrors: Record<string, string[]> = {};
  const parsed = createCheckoutSchema({
    market: config,
    requiresAddress: (id) => SEED_SHIPPING[market].find((m) => m.id === id)?.requiresAddress ?? true,
  }).safeParse(draftToFormValues(draft));
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0] ?? "form");
      (fieldErrors[key] ??= []).push(issue.message);
    }
  }
  if (!shipping || !shipping.isAvailable) (fieldErrors.shippingMethodId ??= []).push("shipping");
  if (!payment || !payment.isAvailable) (fieldErrors.paymentMethodId ??= []).push("payment");
  if (Object.keys(fieldErrors).length > 0) {
    throw new DataSourceError("validation", "Checkout validation failed", { status: 422, code: "validation_failed", fieldErrors });
  }

  const cart = validateCart(draft.lines, locale, market);
  if (!cart.isCheckoutReady || !cart.subtotal) {
    throw new DataSourceError("conflict", "Cart changed", { status: 409, code: "cart_changed", details: cart });
  }

  const shippingPrice = shipping!.price === null ? null : { amount: shipping!.price * 100, currency: config.currency };
  const id = crypto.randomUUID();
  const regions: Readonly<Record<string, string>> = getDictionary(locale).regions;
  const regionLabel = regions[draft.address.region] ?? draft.address.region;
  const dto: OrderDto = {
    id,
    number: `DEMO-${randomDigits(6)}`,
    status: "pending_confirmation",
    isDemo: true,
    market,
    createdAt: new Date().toISOString(),
    items: cart.lines.map((line) => ({
      variantId: line.variantId,
      productId: line.productId ?? "",
      slug: line.product?.slug ?? "",
      name: line.product?.name ?? "",
      sku: line.product?.sku ?? "",
      colorName: line.product?.colorName ?? "",
      sizeLabel: line.product?.sizeLabel ?? "",
      quantity: line.quantity,
      unitPrice: line.unitPrice!,
      lineTotal: line.lineTotal!,
      imageUrl: line.product?.image?.url ?? null,
    })),
    subtotal: cart.subtotal,
    shipping: shippingPrice,
    total: { amount: cart.subtotal.amount + (shippingPrice?.amount ?? 0), currency: config.currency },
    shippingMethodTitle: t(shipping!.title, locale),
    paymentMethodTitle: t(payment!.title, locale),
    recipient: {
      name: `${draft.contact.firstName} ${draft.contact.lastName}`.trim(),
      phone: draft.contact.phone,
      email: draft.contact.email,
      addressSummary: shipping!.requiresAddress
        ? [draft.address.postalCode, regionLabel, draft.address.city, draft.address.addressLine].filter(Boolean).join(", ")
        : `${t(shipping!.title, locale)} · ${regionLabel}`,
    },
  };

  store.orders.set(id, { dto, expiresAt: Date.now() + ORDER_TTL_MS });
  store.idempotency.set(request.idempotencyKey, id);
  return dto;
}

export function getOrder(id: string): OrderDto | null {
  const store = orderStore();
  pruneOrders(store);
  return store.orders.get(id)?.dto ?? null;
}

// ── Виртуальная примерочная (демо) ─────────────────────────────────────────
// Роли по типу товара повторяют значения по умолчанию backend (VirtualWardrobeSettings).
// В mock-режиме нет авторизации и AI-провайдера: сборка образов работает, AI-примерка честно недоступна.

const WARDROBE_TYPE_ROLES: Readonly<Record<string, WardrobeRole>> = {
  polo: "tops",
  tee: "tops",
  shirt: "tops",
  jumper: "tops",
  cardigan: "tops",
  trousers: "bottoms",
  jeans: "bottoms",
  blazer: "outerwear",
  jacket: "outerwear",
  coat: "outerwear",
  suit: "sets",
  tracksuit: "sets",
};
const WARDROBE_CATEGORY_ROLES: Readonly<Record<string, WardrobeRole>> = {
  shirts: "tops",
  polo: "tops",
  knitwear: "tops",
  trousers: "bottoms",
  outerwear: "outerwear",
  suits: "sets",
  sportswear: "sets",
};

export function wardrobeSettings() {
  return {
    tryOn: { enabled: false, available: false, reason: "demo_mode", provider: "mock", isDemo: true },
    dailyTryOnLimit: 0,
    maxUploadBytes: 8 * 1024 * 1024,
    acceptedTypes: ["image/jpeg", "image/png", "image/webp"],
    retentionDays: 3,
    allowedCategories: ["tops", "bottoms", "outerwear"],
    consentVersion: "demo",
    productTypeRoles: WARDROBE_TYPE_ROLES,
    categoryRoles: WARDROBE_CATEGORY_ROLES,
    features: { arMirror: false, avatar3d: false },
  };
}

export function listWardrobeCatalog(query: WardrobeCatalogQuery, locale: Locale, market: MarketCode) {
  const rows = SEED_PRODUCTS.flatMap((product) => {
    const role = WARDROBE_TYPE_ROLES[product.type] ?? WARDROBE_CATEGORY_ROLES[product.category];
    if (!role || !query.roles.includes(role)) return [];
    if (query.productIds && query.productIds.length > 0 && !query.productIds.includes(product.id)) return [];
    return [{ product, role }];
  }).sort((a, b) => a.product.popularity - b.product.popularity);
  const start = (query.page - 1) * query.pageSize;
  return {
    items: rows.slice(start, start + query.pageSize).map(({ product, role }) => {
      const summary = toSummaryDto(product, locale, market);
      return {
        ...summary,
        images: imagesOf(product, locale).map((img) => ({ ...img, colorId: null, thumbUrl: img.url })),
        role,
        // Демо-иллюстрации — не фото реальной одежды: генерировать на них было бы введением в заблуждение.
        tryOnAvailable: false,
        tryOnUnavailableReason: "demo_image",
      };
    }),
    page: query.page,
    pageSize: query.pageSize,
    total: rows.length,
  };
}
