import type { Metadata } from "next";
import { resolveLocale } from "@/i18n/server";
import { pageMetadata } from "@/lib/seo";
import { ROUTES } from "@/config/navigation";
import { getRepositories } from "@/infrastructure/container";
import { getRequestContext } from "@/lib/server/request-context";
import type { WardrobeSettings } from "@/domain/models/wardrobe";
import { wardrobeText } from "@/features/virtual-wardrobe/i18n";
import { WardrobeApp, type WardrobePreselect } from "@/components/virtual-wardrobe/wardrobe-app";

type Props = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

/** Без backend страница остаётся рабочей: сборка образов доступна, AI-примерка честно помечена недоступной. */
const FALLBACK_SETTINGS: WardrobeSettings = {
  tryOn: { enabled: false, available: false, reason: "provider_not_configured", provider: "none", isDemo: false },
  dailyTryOnLimit: 0,
  maxUploadBytes: 8 * 1024 * 1024,
  acceptedTypes: ["image/jpeg", "image/png", "image/webp"],
  retentionDays: 3,
  allowedCategories: [],
  consentVersion: "",
  productTypeRoles: {},
  categoryRoles: {},
  features: {},
};

function param(value: string | string[] | undefined): string | null {
  return typeof value === "string" && /^[\w-]{1,120}$/.test(value) ? value : null;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const locale = resolveLocale((await params).locale);
  const text = wardrobeText(locale);
  return pageMetadata({ locale, path: ROUTES.virtualWardrobe, title: text.meta.title, description: text.meta.description });
}

export default async function VirtualWardrobePage({ params, searchParams }: Props) {
  const locale = resolveLocale((await params).locale);
  const sp = await searchParams;
  const ctx = await getRequestContext(locale);
  const repositories = getRepositories();
  const productId = param(sp.product);
  const [settings, preselected] = await Promise.all([
    repositories.wardrobe.getSettings(ctx).catch(() => FALLBACK_SETTINGS),
    productId
      ? repositories.wardrobe
          .listCatalog({ roles: ["tops", "bottoms", "outerwear", "sets"], productIds: [productId], page: 1, pageSize: 1 }, ctx)
          .then((page) => page.items[0] ?? null)
          .catch(() => null)
      : Promise.resolve(null),
  ]);
  const preselect: WardrobePreselect | null = preselected
    ? { item: preselected, colorId: param(sp.color), variantId: param(sp.variant) }
    : null;
  return <WardrobeApp initialSettings={settings} preselect={preselect} />;
}
