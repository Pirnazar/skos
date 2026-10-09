import { z } from "zod";
import { CURRENCIES } from "@/domain/models/money";
import { MARKET_CODES } from "@/domain/models/common";

/**
 * DTO предварительного REST-контракта (API_CONTRACT.md в корне репозитория).
 * Ответы backend валидируются этими схемами; mock-бэкенд строит ровно такие же объекты,
 * поэтому mock и API проходят через одинаковые мапперы.
 */

export const moneyDto = z.object({
  amount: z.number().int(),
  currency: z.enum(CURRENCIES),
});
export type MoneyDto = z.infer<typeof moneyDto>;

export const imageDto = z.object({
  url: z.string().min(1),
  alt: z.string().default(""),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  isDemo: z.boolean().default(false),
});
export type ImageDto = z.infer<typeof imageDto>;

export const colorDto = z.object({ id: z.string(), name: z.string(), hex: z.string() });
export const sizeDto = z.object({ id: z.string(), label: z.string(), group: z.string().optional() });

export const variantDto = z.object({
  id: z.string().min(1),
  sku: z.string().default(""),
  colorId: z.string(),
  sizeId: z.string(),
  price: moneyDto.nullable(),
  compareAtPrice: moneyDto.nullable().default(null),
  available: z.number().int().min(0),
});
export type VariantDto = z.infer<typeof variantDto>;

export const categoryRefDto = z.object({ id: z.string(), slug: z.string(), name: z.string() });

export const productSummaryDto = z.object({
  id: z.string().min(1),
  slug: z.string().min(1),
  name: z.string(),
  category: categoryRefDto,
  images: z.array(imageDto).default([]),
  colors: z.array(colorDto).default([]),
  sizes: z.array(sizeDto).default([]),
  variants: z.array(variantDto).default([]),
  isNew: z.boolean().default(false),
  tone: z.string().nullable().default(null),
});
export type ProductSummaryDto = z.infer<typeof productSummaryDto>;

export const sizeChartDto = z.object({
  columns: z.array(z.string()),
  rows: z.array(z.object({ sizeId: z.string(), values: z.array(z.string()) })),
  note: z.string().nullable().default(null),
});

export const productDto = productSummaryDto.extend({
  sku: z.string(),
  description: z.string().default(""),
  type: z.object({ id: z.string(), name: z.string() }),
  material: z.object({ id: z.string(), name: z.string() }),
  composition: z.string().nullable().default(null),
  care: z.string().nullable().default(null),
  specs: z.array(z.object({ label: z.string(), value: z.string() })).default([]),
  sizeChart: sizeChartDto.nullable().default(null),
  createdAt: z.string(),
});
export type ProductDto = z.infer<typeof productDto>;

export const facetOptionDto = z.object({
  value: z.string(),
  label: z.string(),
  count: z.number().int().min(0),
  hex: z.string().optional(),
  group: z.string().optional(),
});

export const productListDto = z.object({
  items: z.array(productSummaryDto),
  page: z.number().int().min(1),
  pageSize: z.number().int().min(1),
  total: z.number().int().min(0),
  facets: z.object({
    categories: z.array(facetOptionDto).default([]),
    sizes: z.array(facetOptionDto).default([]),
    colors: z.array(facetOptionDto).default([]),
    materials: z.array(facetOptionDto).default([]),
    price: z.object({ min: moneyDto, max: moneyDto }).nullable().default(null),
  }),
});
export type ProductListDto = z.infer<typeof productListDto>;

export const categoryDto = z.object({
  id: z.string(),
  slug: z.string(),
  name: z.string(),
  productCount: z.number().int().min(0),
  image: z.object({ url: z.string(), alt: z.string().default(""), isDemo: z.boolean().default(false) }).nullable().default(null),
  tone: z.string().nullable().default(null),
});
export type CategoryDto = z.infer<typeof categoryDto>;

export const searchSuggestionsDto = z.object({
  query: z.string(),
  products: z.array(productSummaryDto),
  categories: z.array(z.object({ slug: z.string(), name: z.string(), count: z.number().int().min(0) })),
  total: z.number().int().min(0),
});
export type SearchSuggestionsDto = z.infer<typeof searchSuggestionsDto>;

export const cartLineStatusDto = z.enum(["ok", "quantity_adjusted", "out_of_stock", "price_unavailable", "not_found"]);

export const validatedCartLineDto = z.object({
  variantId: z.string(),
  productId: z.string().nullable(),
  requestedQuantity: z.number().int().min(0),
  quantity: z.number().int().min(0),
  available: z.number().int().min(0),
  status: cartLineStatusDto,
  product: z
    .object({
      slug: z.string(),
      name: z.string(),
      sku: z.string(),
      image: imageDto.nullable(),
      tone: z.string().nullable().default(null),
      colorName: z.string(),
      sizeLabel: z.string(),
    })
    .nullable(),
  unitPrice: moneyDto.nullable(),
  lineTotal: moneyDto.nullable(),
  alternatives: z
    .array(z.object({ variantId: z.string(), sizeId: z.string(), sizeLabel: z.string(), available: z.number().int().min(0) }))
    .default([]),
});

export const cartValidationDto = z.object({
  lines: z.array(validatedCartLineDto),
  subtotal: moneyDto.nullable(),
  itemCount: z.number().int().min(0),
  isCheckoutReady: z.boolean(),
  validatedAt: z.string(),
});
export type CartValidationDto = z.infer<typeof cartValidationDto>;

export const shippingMethodDto = z.object({
  id: z.string(),
  title: z.string(),
  description: z.string().default(""),
  requiresAddress: z.boolean(),
  price: moneyDto.nullable(),
  isAvailable: z.boolean(),
  unavailableReason: z.string().nullable().default(null),
});

export const paymentMethodDto = z.object({
  id: z.string(),
  title: z.string(),
  description: z.string().default(""),
  kind: z.enum(["cash_on_delivery", "card_on_delivery", "online"]),
  isAvailable: z.boolean(),
  unavailableReason: z.string().nullable().default(null),
});

export const checkoutPreviewDto = z.object({
  cart: cartValidationDto,
  subtotal: moneyDto.nullable(),
  shipping: moneyDto.nullable(),
  shippingIsFinal: z.boolean(),
  total: moneyDto.nullable(),
});

export const orderStatusDto = z.enum(["pending_confirmation", "confirmed", "cancelled", "failed"]);

export const orderDto = z.object({
  id: z.string(),
  number: z.string(),
  status: orderStatusDto,
  isDemo: z.boolean().default(false),
  market: z.enum(MARKET_CODES),
  createdAt: z.string(),
  items: z.array(
    z.object({
      variantId: z.string(),
      productId: z.string(),
      slug: z.string(),
      name: z.string(),
      sku: z.string(),
      colorName: z.string(),
      sizeLabel: z.string(),
      quantity: z.number().int().min(1),
      unitPrice: moneyDto,
      lineTotal: moneyDto,
      imageUrl: z.string().nullable().default(null),
    }),
  ),
  subtotal: moneyDto,
  shipping: moneyDto.nullable(),
  total: moneyDto,
  shippingMethodTitle: z.string(),
  paymentMethodTitle: z.string(),
  recipient: z.object({
    name: z.string(),
    phone: z.string(),
    email: z.string().default(""),
    addressSummary: z.string(),
  }),
});
export type OrderDto = z.infer<typeof orderDto>;

export const customerDto = z.object({
  id: z.string(),
  firstName: z.string(),
  lastName: z.string(),
  email: z.string(),
  phone: z.string(),
  marketingConsent: z.boolean().default(false),
});

export const customerAddressDto = z.object({
  id: z.string(),
  label: z.string().default(""),
  country: z.enum(MARKET_CODES),
  region: z.string(),
  city: z.string(),
  addressLine: z.string(),
  postalCode: z.string().default(""),
  isDefault: z.boolean().default(false),
});

export const customerOrderSummaryDto = z.object({
  id: z.string(),
  number: z.string(),
  status: orderStatusDto,
  createdAt: z.string(),
  total: moneyDto,
  itemCount: z.number().int().min(0),
});

/** Единый формат ошибок backend. */
export const apiErrorDto = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    fieldErrors: z.record(z.string(), z.array(z.string())).optional(),
    details: z.unknown().optional(),
  }),
});
export type ApiErrorDto = z.infer<typeof apiErrorDto>;
