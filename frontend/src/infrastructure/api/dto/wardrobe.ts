import { z } from "zod";
import { WARDROBE_ROLES } from "@/domain/models/wardrobe";
import { imageDto, productSummaryDto } from "./schemas";

/** DTO модуля «Виртуальная примерочная» (backend: /public|customer/virtual-wardrobe, docs/virtual-wardrobe.md). */

export const wardrobeRoleDto = z.enum(WARDROBE_ROLES);

export const wardrobeItemDto = productSummaryDto.extend({
  images: z
    .array(imageDto.extend({ colorId: z.string().nullable().default(null), thumbUrl: z.string().nullable().optional() }))
    .default([]),
  role: wardrobeRoleDto,
  tryOnAvailable: z.boolean(),
  tryOnUnavailableReason: z.string().nullable().default(null),
});
export type WardrobeItemDto = z.infer<typeof wardrobeItemDto>;

export const wardrobeCatalogDto = z.object({
  items: z.array(wardrobeItemDto),
  page: z.number().int(),
  pageSize: z.number().int(),
  total: z.number().int(),
});
export type WardrobeCatalogDto = z.infer<typeof wardrobeCatalogDto>;

export const wardrobeSettingsDto = z.object({
  tryOn: z.object({
    enabled: z.boolean(),
    available: z.boolean(),
    reason: z.string().nullable().default(null),
    provider: z.string(),
    isDemo: z.boolean(),
  }),
  dailyTryOnLimit: z.number().int().min(0),
  maxUploadBytes: z.number().int().positive(),
  acceptedTypes: z.array(z.string()),
  retentionDays: z.number().int().positive(),
  allowedCategories: z.array(wardrobeRoleDto),
  consentVersion: z.string(),
  productTypeRoles: z.record(z.string(), wardrobeRoleDto),
  categoryRoles: z.record(z.string(), wardrobeRoleDto),
  features: z.record(z.string(), z.boolean()).default({}),
});
export type WardrobeSettingsDto = z.infer<typeof wardrobeSettingsDto>;

/** Подписанная ссылка backend на приватный файл, относительно namespace примерочной. */
export const signedFileDto = z.string().regex(/^files\/[0-9a-f-]{36}\?exp=\d{1,12}&sig=[0-9a-f]{20,64}$/);

export const assetDto = z.object({
  id: z.string().uuid(),
  url: signedFileDto,
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  expiresAt: z.string(),
});

export const consentDto = z.object({
  granted: z.boolean(),
  termsVersion: z.string().nullable().default(null),
  currentVersion: z.string(),
  grantedAt: z.string().nullable().default(null),
});

export const tryOnDto = z.object({
  id: z.string().uuid(),
  status: z.enum(["pending", "processing", "completed", "failed", "expired", "deleted"]),
  role: wardrobeRoleDto,
  category: z.string(),
  productVariantId: z.string().nullable(),
  productId: z.string().nullable(),
  originalUrl: signedFileDto.nullable(),
  resultUrl: signedFileDto.nullable(),
  errorCode: z.string().nullable(),
  retryable: z.boolean(),
  isDemo: z.boolean(),
  provider: z.string(),
  createdAt: z.string(),
  finishedAt: z.string().nullable(),
  expiresAt: z.string(),
});
export type TryOnDto = z.infer<typeof tryOnDto>;

export const tryOnListDto = z.object({
  items: z.array(tryOnDto),
  quota: z.object({ limit: z.number().int(), used: z.number().int(), remaining: z.number().int() }),
});

export const lookDto = z.object({
  id: z.string().uuid(),
  name: z.string(),
  items: z.array(z.object({ productVariantId: z.string(), productId: z.string(), role: wardrobeRoleDto })),
  previewUrl: signedFileDto.nullable(),
  clientRef: z.string().nullable().default(null),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type LookDto = z.infer<typeof lookDto>;
