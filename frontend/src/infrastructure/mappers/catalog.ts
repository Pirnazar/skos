import type { Money } from "@/domain/models/money";
import type { Category, ProductListResult, SearchSuggestions, FacetOption } from "@/domain/models/catalog";
import type {
  Product,
  ProductImage,
  ProductSummary,
  ProductVariant,
  QuickAddOptions,
} from "@/domain/models/product";
import { stockStatusFor } from "@/domain/services/inventory";
import type {
  CategoryDto,
  ImageDto,
  MoneyDto,
  ProductDto,
  ProductListDto,
  ProductSummaryDto,
  SearchSuggestionsDto,
  VariantDto,
} from "../api/dto/schemas";

const DEFAULT_TONE = "#E7E4DC";

export function mapMoney(dto: MoneyDto): Money {
  return { amount: dto.amount, currency: dto.currency };
}

export function mapMoneyOrNull(dto: MoneyDto | null | undefined): Money | null {
  return dto ? mapMoney(dto) : null;
}

export function mapImage(dto: ImageDto): ProductImage {
  return { url: dto.url, alt: dto.alt, width: dto.width, height: dto.height, isDemo: dto.isDemo };
}

export function mapVariant(dto: VariantDto): ProductVariant {
  return {
    id: dto.id,
    sku: dto.sku,
    colorId: dto.colorId,
    sizeId: dto.sizeId,
    price: mapMoneyOrNull(dto.price),
    compareAtPrice: mapMoneyOrNull(dto.compareAtPrice),
    inventory: { available: dto.available, status: stockStatusFor(dto.available) },
  };
}

/** Цена «от»: минимум среди доступных вариантов; если доступных нет — минимум среди всех с ценой. */
function pickDisplayPrice(variants: readonly ProductVariant[]): { price: Money | null; compareAt: Money | null } {
  const priced = variants.filter((v) => v.price !== null);
  const purchasable = priced.filter((v) => v.inventory.available > 0);
  const pool = purchasable.length > 0 ? purchasable : priced;
  let best: ProductVariant | null = null;
  for (const v of pool) {
    if (!best || (v.price && best.price && v.price.amount < best.price.amount)) best = v;
  }
  if (!best?.price) return { price: null, compareAt: null };
  const compareAt = best.compareAtPrice && best.compareAtPrice.amount > best.price.amount ? best.compareAtPrice : null;
  return { price: best.price, compareAt };
}

function buildQuickAdd(dto: ProductSummaryDto, variants: readonly ProductVariant[]): QuickAddOptions | null {
  for (const color of dto.colors) {
    const forColor = variants.filter((v) => v.colorId === color.id);
    if (!forColor.some((v) => v.price !== null && v.inventory.available > 0)) continue;
    const sizes = dto.sizes.flatMap((size) => {
      const variant = forColor.find((v) => v.sizeId === size.id);
      if (!variant) return [];
      return [{
        variantId: variant.id,
        sizeId: size.id,
        label: size.label,
        available: variant.price === null ? 0 : variant.inventory.available,
      }];
    });
    return { colorId: color.id, colorName: color.name, sizes };
  }
  return null;
}

export function mapProductSummary(dto: ProductSummaryDto): ProductSummary {
  const variants = dto.variants.map(mapVariant);
  const { price, compareAt } = pickDisplayPrice(variants);
  const totalAvailable = variants.reduce((acc, v) => acc + (v.price === null ? 0 : v.inventory.available), 0);
  return {
    id: dto.id,
    slug: dto.slug,
    name: dto.name,
    category: { ...dto.category },
    price,
    compareAtPrice: compareAt,
    images: dto.images.map(mapImage),
    colors: dto.colors.map((c) => ({ ...c })),
    isNew: dto.isNew,
    stockStatus: stockStatusFor(totalAvailable),
    quickAdd: buildQuickAdd(dto, variants),
    tone: dto.tone ?? DEFAULT_TONE,
  };
}

export function mapProduct(dto: ProductDto): Product {
  const summary = mapProductSummary(dto);
  return {
    ...summary,
    sku: dto.sku,
    description: dto.description,
    type: { ...dto.type },
    material: { ...dto.material },
    composition: dto.composition,
    care: dto.care,
    specs: dto.specs.map((s) => ({ ...s })),
    sizes: dto.sizes.map((s) => ({ id: s.id, label: s.label })),
    variants: dto.variants.map(mapVariant),
    sizeChart: dto.sizeChart
      ? {
          columns: [...dto.sizeChart.columns],
          rows: dto.sizeChart.rows.map((r) => ({ sizeId: r.sizeId, values: [...r.values] })),
          note: dto.sizeChart.note,
        }
      : null,
    createdAt: dto.createdAt,
  };
}

function mapFacet(dto: ProductListDto["facets"]["sizes"][number]): FacetOption {
  return { value: dto.value, label: dto.label, count: dto.count, hex: dto.hex, group: dto.group };
}

export function mapProductList(dto: ProductListDto): ProductListResult {
  return {
    items: dto.items.map(mapProductSummary),
    page: dto.page,
    pageSize: dto.pageSize,
    total: dto.total,
    facets: {
      categories: dto.facets.categories.map(mapFacet),
      sizes: dto.facets.sizes.map(mapFacet),
      colors: dto.facets.colors.map(mapFacet),
      materials: dto.facets.materials.map(mapFacet),
      price: dto.facets.price ? { min: mapMoney(dto.facets.price.min), max: mapMoney(dto.facets.price.max) } : null,
    },
  };
}

export function mapCategory(dto: CategoryDto): Category {
  return {
    id: dto.id,
    slug: dto.slug,
    name: dto.name,
    productCount: dto.productCount,
    image: dto.image ? { ...dto.image } : null,
    tone: dto.tone ?? DEFAULT_TONE,
  };
}

export function mapSearchSuggestions(dto: SearchSuggestionsDto): SearchSuggestions {
  return {
    query: dto.query,
    products: dto.products.map(mapProductSummary),
    categories: dto.categories.map((c) => ({ ...c })),
    total: dto.total,
  };
}
