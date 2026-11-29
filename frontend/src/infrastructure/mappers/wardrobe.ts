import type {
  SavedLook,
  TryOnJob,
  UploadedPhoto,
  WardrobeCatalogPage,
  WardrobeItem,
  WardrobeSettings,
} from "@/domain/models/wardrobe";
import type { WardrobeCatalogDto, WardrobeItemDto, WardrobeSettingsDto, LookDto, TryOnDto } from "../api/dto/wardrobe";
import type { z } from "zod";
import type { assetDto } from "../api/dto/wardrobe";
import { mapProductSummary, mapVariant } from "./catalog";

/** Ссылки на приватные файлы всегда идут через BFF того же origin — браузер не видит backend. */
export const WARDROBE_BFF_PREFIX = "/api/virtual-wardrobe/";

export function fileUrl(path: string | null): string | null {
  return path ? `${WARDROBE_BFF_PREFIX}${path}` : null;
}

export function mapWardrobeItem(dto: WardrobeItemDto): WardrobeItem {
  const summary = mapProductSummary(dto);
  return {
    productId: dto.id,
    slug: dto.slug,
    name: dto.name,
    category: { ...dto.category },
    role: dto.role,
    colors: dto.colors.map((c) => ({ ...c })),
    sizes: dto.sizes.map((s) => ({ id: s.id, label: s.label })),
    variants: dto.variants.map(mapVariant),
    images: dto.images.map((img) => ({
      url: img.url,
      thumbUrl: img.thumbUrl ?? img.url,
      alt: img.alt,
      width: img.width,
      height: img.height,
      isDemo: img.isDemo,
      colorId: img.colorId,
    })),
    price: summary.price,
    tone: summary.tone,
    isNew: dto.isNew,
    tryOnAvailable: dto.tryOnAvailable,
    tryOnUnavailableReason: dto.tryOnUnavailableReason,
  };
}

export function mapWardrobeCatalog(dto: WardrobeCatalogDto): WardrobeCatalogPage {
  return { items: dto.items.map(mapWardrobeItem), page: dto.page, pageSize: dto.pageSize, total: dto.total };
}

export function mapWardrobeSettings(dto: WardrobeSettingsDto): WardrobeSettings {
  return {
    tryOn: { ...dto.tryOn },
    dailyTryOnLimit: dto.dailyTryOnLimit,
    maxUploadBytes: dto.maxUploadBytes,
    acceptedTypes: [...dto.acceptedTypes],
    retentionDays: dto.retentionDays,
    allowedCategories: [...dto.allowedCategories],
    consentVersion: dto.consentVersion,
    productTypeRoles: { ...dto.productTypeRoles },
    categoryRoles: { ...dto.categoryRoles },
    features: { ...dto.features },
  };
}

export function mapTryOn(dto: TryOnDto): TryOnJob {
  return {
    id: dto.id,
    status: dto.status,
    role: dto.role,
    productVariantId: dto.productVariantId,
    productId: dto.productId,
    originalUrl: fileUrl(dto.originalUrl),
    resultUrl: fileUrl(dto.resultUrl),
    errorCode: dto.errorCode,
    retryable: dto.retryable,
    isDemo: dto.isDemo,
    createdAt: dto.createdAt,
    finishedAt: dto.finishedAt,
    expiresAt: dto.expiresAt,
  };
}

export function mapLook(dto: LookDto): SavedLook {
  return {
    id: dto.id,
    name: dto.name,
    items: dto.items.map((i) => ({ productId: i.productId, variantId: i.productVariantId, role: i.role })),
    previewUrl: fileUrl(dto.previewUrl),
    createdAt: dto.createdAt,
    source: "account",
  };
}

export function mapAsset(dto: z.infer<typeof assetDto>): UploadedPhoto {
  return { id: dto.id, url: fileUrl(dto.url)!, width: dto.width, height: dto.height, expiresAt: dto.expiresAt };
}
