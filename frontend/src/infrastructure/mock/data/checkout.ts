import type { MarketCode } from "@/domain/models/common";
import type { L10n } from "./dictionaries";

/**
 * Демо-конфигурация способов доставки и оплаты (из макетов, skos-core.js → MARKETS).
 * Тарифы не утверждены, поэтому стоимость курьера = null («рассчитывается магазином»).
 * Онлайн-оплата не подключена — показывается неактивной.
 */
export interface SeedShippingMethod {
  readonly id: string;
  readonly title: L10n;
  readonly description: L10n;
  readonly requiresAddress: boolean;
  /** Цена в основных единицах; null — рассчитывается магазином. */
  readonly price: number | null;
  readonly isAvailable: boolean;
  readonly unavailableReason: L10n | null;
}

export interface SeedPaymentMethod {
  readonly id: string;
  readonly kind: "cash_on_delivery" | "card_on_delivery" | "online";
  readonly title: L10n;
  readonly description: L10n;
  readonly isAvailable: boolean;
  readonly unavailableReason: L10n | null;
}

const COURIER: SeedShippingMethod = {
  id: "courier",
  title: { ru: "Курьерская доставка", tk: "Kurýer arkaly eltip bermek" },
  description: {
    ru: "Стоимость и сроки — по тарифам магазина, подтверждаются после оформления",
    tk: "Bahasy we möhleti — dükanyň nyrhlary boýunça, resmileşdirilenden soň tassyklanýar",
  },
  requiresAddress: true,
  price: null,
  isAvailable: true,
  unavailableReason: null,
};

export const SEED_SHIPPING: Readonly<Record<MarketCode, readonly SeedShippingMethod[]>> = {
  TM: [
    COURIER,
    {
      id: "pickup",
      title: { ru: "Самовывоз из магазина", tk: "Dükandan alyp gitmek" },
      description: { ru: "Адреса магазинов подключаются из настроек", tk: "Dükanlaryň salgylary sazlamalardan alynýar" },
      requiresAddress: false,
      price: 0,
      isAvailable: true,
      unavailableReason: null,
    },
    {
      id: "service",
      title: { ru: "Служба доставки", tk: "Eltip beriş gullugy" },
      description: { ru: "Партнёр и условия задаются в настройках", tk: "Hyzmatdaş we şertler sazlamalarda bellenýär" },
      requiresAddress: true,
      price: null,
      isAvailable: false,
      unavailableReason: { ru: "Партнёр доставки не подключён", tk: "Eltip beriş hyzmatdaşy birikdirilmedi" },
    },
  ],
  RU: [
    COURIER,
    {
      id: "pickup_point",
      title: { ru: "Пункт выдачи", tk: "Bermek nokady" },
      description: { ru: "Подключается для рынка России", tk: "Russiýa bazary üçin birikdirilýär" },
      requiresAddress: false,
      price: null,
      isAvailable: false,
      unavailableReason: { ru: "Сервис пунктов выдачи не подключён", tk: "Bermek nokatlarynyň hyzmaty birikdirilmedi" },
    },
  ],
};

const ONLINE: SeedPaymentMethod = {
  id: "online",
  kind: "online",
  title: { ru: "Онлайн-оплата картой", tk: "Kart bilen onlaýn töleg" },
  description: { ru: "Появится после подключения платёжного сервиса", tk: "Töleg hyzmaty birikdirilenden soň peýda bolar" },
  isAvailable: false,
  unavailableReason: { ru: "Платёжный сервис не подключён", tk: "Töleg hyzmaty birikdirilmedi" },
};

export const SEED_PAYMENT: Readonly<Record<MarketCode, readonly SeedPaymentMethod[]>> = {
  TM: [
    {
      id: "cash",
      kind: "cash_on_delivery",
      title: { ru: "Наличными при получении", tk: "Alanyňyzda nagt" },
      description: { ru: "Оплата курьеру или в магазине", tk: "Kurýere ýa-da dükanda tölemek" },
      isAvailable: true,
      unavailableReason: null,
    },
    {
      id: "card_on_delivery",
      kind: "card_on_delivery",
      title: { ru: "Картой при получении", tk: "Alanyňyzda kart bilen" },
      description: { ru: "Если доступно у выбранного способа доставки", tk: "Saýlanan eltip beriş usulynda elýeterli bolsa" },
      isAvailable: true,
      unavailableReason: null,
    },
    ONLINE,
  ],
  RU: [
    {
      id: "card_on_delivery",
      kind: "card_on_delivery",
      title: { ru: "Картой при получении", tk: "Alanyňyzda kart bilen" },
      description: { ru: "Если доступно у выбранного способа доставки", tk: "Saýlanan eltip beriş usulynda elýeterli bolsa" },
      isAvailable: true,
      unavailableReason: null,
    },
    ONLINE,
  ],
};
