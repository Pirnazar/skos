/**
 * Бренд и реквизиты. Всё, что не подтверждено владельцем, оставлено null —
 * интерфейс показывает служебную пометку вместо выдуманных данных.
 */
export interface LogoAsset {
  readonly src: string;
  readonly width: number;
  readonly height: number;
}

export interface SocialLink {
  readonly id: "instagram" | "telegram" | "vk" | "tiktok" | "youtube";
  readonly url: string;
}

export interface SellerDetails {
  readonly legalName: string;
  readonly taxId: string;
  readonly registrationNumber: string;
  readonly address: string;
  readonly email: string;
  readonly phone: string;
}

export const siteConfig = {
  name: "SKOS",
  brand: {
    /**
     * Оригинальный логотип SKOS. Файл в предоставленных дизайн-ресурсах отсутствует
     * (в макетах — пунктирный placeholder). Положите SVG в public/assets/brand/skos-logo.svg
     * и раскомментируйте:
     *
     * logo: { src: "/assets/brand/skos-logo.svg", width: 120, height: 40 },
     */
    logo: null as LogoAsset | null,
    logoInverse: null as LogoAsset | null,
  },
  /** Ссылки на соцсети — только подтверждённые. Пока не предоставлены. */
  social: [] as readonly SocialLink[],
  /** Контакты для покупателей — не предоставлены. */
  contacts: null as { readonly phone: string; readonly email: string; readonly hours: string } | null,
  /** Реквизиты продавца — обязательны до запуска продаж (особенно для РФ). Не предоставлены. */
  seller: null as SellerDetails | null,
} as const;
