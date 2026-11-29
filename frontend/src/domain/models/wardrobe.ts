import type { Money } from "./money";
import type { CategoryRef, ProductColor, ProductImage, ProductSize, ProductVariant } from "./product";

/**
 * Виртуальная примерочная. Товары — реальные карточки каталога (цены, остатки, варианты не копируются);
 * образ хранит только ID вариантов. «sets» — костюмы и спортивные костюмы: занимают верх и низ одновременно.
 */
export const WARDROBE_ROLES = ["tops", "bottoms", "outerwear", "sets"] as const;
export type WardrobeRole = (typeof WARDROBE_ROLES)[number];

export function isWardrobeRole(value: unknown): value is WardrobeRole {
  return typeof value === "string" && (WARDROBE_ROLES as readonly string[]).includes(value);
}

export interface WardrobeImage extends ProductImage {
  /** Цвет, к которому относится фото; null — общее фото товара. */
  readonly colorId: string | null;
  readonly thumbUrl: string;
}

export interface WardrobeItem {
  readonly productId: string;
  readonly slug: string;
  readonly name: string;
  readonly category: CategoryRef;
  readonly role: WardrobeRole;
  readonly colors: readonly ProductColor[];
  readonly sizes: readonly ProductSize[];
  readonly variants: readonly ProductVariant[];
  readonly images: readonly WardrobeImage[];
  /** Цена «от» среди доступных вариантов в валюте рынка. */
  readonly price: Money | null;
  readonly tone: string;
  readonly isNew: boolean;
  readonly tryOnAvailable: boolean;
  /** category_not_supported | garment_image_unavailable | demo_image */
  readonly tryOnUnavailableReason: string | null;
}

export interface WardrobeCatalogPage {
  readonly items: readonly WardrobeItem[];
  readonly page: number;
  readonly pageSize: number;
  readonly total: number;
}

export interface WardrobeCatalogQuery {
  readonly roles: readonly WardrobeRole[];
  readonly productIds?: readonly string[];
  readonly page: number;
  readonly pageSize: number;
}

export interface TryOnAvailability {
  readonly enabled: boolean;
  readonly available: boolean;
  /** disabled | provider_not_configured | mock_provider_disabled | storage_not_configured | demo_mode */
  readonly reason: string | null;
  readonly provider: string;
  /** Результат не генерируется AI (mock-провайдер) — показывается как демонстрация. */
  readonly isDemo: boolean;
}

export interface WardrobeSettings {
  readonly tryOn: TryOnAvailability;
  readonly dailyTryOnLimit: number;
  readonly maxUploadBytes: number;
  readonly acceptedTypes: readonly string[];
  readonly retentionDays: number;
  readonly allowedCategories: readonly WardrobeRole[];
  readonly consentVersion: string;
  readonly productTypeRoles: Readonly<Record<string, WardrobeRole>>;
  readonly categoryRoles: Readonly<Record<string, WardrobeRole>>;
  /** Будущие AR Mirror / 3D-аватар. В MVP не реализованы и не показываются как готовые функции. */
  readonly features: Readonly<Record<string, boolean>>;
}

export interface OutfitSlot {
  readonly role: WardrobeRole;
  readonly productId: string;
  readonly colorId: string | null;
  /** Выбранный вариант (цвет × размер); null — размер ещё не выбран. */
  readonly variantId: string | null;
}

export type Outfit = Readonly<Partial<Record<WardrobeRole, OutfitSlot>>>;

export interface SavedLookItem {
  readonly productId: string;
  readonly variantId: string;
  readonly role: WardrobeRole;
}

export interface SavedLook {
  readonly id: string;
  readonly name: string;
  readonly items: readonly SavedLookItem[];
  /** Временная подписанная ссылка на результат примерки (только для своего аккаунта). */
  readonly previewUrl: string | null;
  readonly createdAt: string;
  /** account — в личном кабинете; local — в этом браузере (гость), синхронизируется после входа. */
  readonly source: "account" | "local";
}

export type TryOnStatus = "pending" | "processing" | "completed" | "failed" | "expired" | "deleted";

export interface TryOnJob {
  readonly id: string;
  readonly status: TryOnStatus;
  readonly role: WardrobeRole;
  readonly productVariantId: string | null;
  readonly productId: string | null;
  readonly originalUrl: string | null;
  readonly resultUrl: string | null;
  readonly errorCode: string | null;
  readonly retryable: boolean;
  readonly isDemo: boolean;
  readonly createdAt: string;
  readonly finishedAt: string | null;
  readonly expiresAt: string;
}

export interface UploadedPhoto {
  readonly id: string;
  readonly url: string;
  readonly width: number;
  readonly height: number;
  readonly expiresAt: string;
}

export interface TryOnConsentState {
  readonly granted: boolean;
  readonly termsVersion: string | null;
  readonly currentVersion: string;
}

export interface TryOnQuota {
  readonly limit: number;
  readonly used: number;
  readonly remaining: number;
}
