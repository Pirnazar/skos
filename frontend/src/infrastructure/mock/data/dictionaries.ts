import type { Locale } from "@/domain/models/common";

/** Локализованная строка в mock-данных. Backend отдаёт уже переведённые значения по ?locale=. */
export type L10n = Readonly<Record<Locale, string>>;

export const COLORS = {
  ecru: { hex: "#EDE6D6", name: { ru: "Экрю", tk: "Krem" }, code: "ECR" },
  sand: { hex: "#C9B99E", name: { ru: "Песочный", tk: "Çäge reňki" }, code: "SND" },
  green: { hex: "#24392F", name: { ru: "Тёмно-зелёный", tk: "Goýy ýaşyl" }, code: "GRN" },
  graphite: { hex: "#3A3D3A", name: { ru: "Графит", tk: "Grafit" }, code: "GRF" },
  white: { hex: "#FFFFFF", name: { ru: "Белый", tk: "Ak" }, code: "WHT" },
  brown: { hex: "#6B4E3A", name: { ru: "Коричневый", tk: "Goňur" }, code: "BRN" },
  grey: { hex: "#A7A9A4", name: { ru: "Серый меланж", tk: "Çal melanž" }, code: "GRY" },
  black: { hex: "#1D1F1E", name: { ru: "Чёрный", tk: "Gara" }, code: "BLK" },
  olive: { hex: "#6B6E52", name: { ru: "Оливковый", tk: "Zeýtun reňki" }, code: "OLV" },
  navy: { hex: "#232B3B", name: { ru: "Тёмно-синий", tk: "Goýy gök" }, code: "NVY" },
  sky: { hex: "#B9CCE0", name: { ru: "Голубой", tk: "Açyk gök" }, code: "SKY" },
  indigo: { hex: "#3B5578", name: { ru: "Индиго", tk: "Indigo" }, code: "IND" },
} as const satisfies Record<string, { hex: string; name: L10n; code: string }>;

export type ColorId = keyof typeof COLORS;

export const CATEGORIES = {
  suits: { name: { ru: "Костюмы и пиджаки", tk: "Kostýumlar we pijaklar" }, photo: "hc1", tone: "#D3D5D0", order: 1 },
  shirts: { name: { ru: "Рубашки", tk: "Köýnekler" }, photo: "c2", tone: "#DFE2DA", order: 2 },
  polo: { name: { ru: "Поло и футболки", tk: "Polo we futbolkalar" }, photo: "c1", tone: "#E6E0D3", order: 3 },
  trousers: { name: { ru: "Брюки и джинсы", tk: "Balaklar we jinsler" }, photo: "c4", tone: "#DDD5C5", order: 4 },
  knitwear: { name: { ru: "Трикотаж", tk: "Trikotaž" }, photo: "c8", tone: "#D9DDD6", order: 5 },
  outerwear: { name: { ru: "Верхняя одежда", tk: "Daşky eşikler" }, photo: "c9", tone: "#DCD3C6", order: 6 },
  accessories: { name: { ru: "Аксессуары", tk: "Aksessuarlar" }, photo: null, tone: "#DED6CB", order: 7 },
} as const satisfies Record<string, { name: L10n; photo: string | null; tone: string; order: number }>;

export type CategoryId = keyof typeof CATEGORIES;

export const TYPES = {
  polo: { ru: "Поло", tk: "Polo" },
  tee: { ru: "Футболка", tk: "Futbolka" },
  shirt: { ru: "Рубашка", tk: "Köýnek" },
  trousers: { ru: "Брюки", tk: "Balak" },
  jeans: { ru: "Джинсы", tk: "Jins" },
  blazer: { ru: "Пиджак", tk: "Pijak" },
  suit: { ru: "Костюм", tk: "Kostýum" },
  jumper: { ru: "Джемпер", tk: "Jemper" },
  cardigan: { ru: "Кардиган", tk: "Kardigan" },
  jacket: { ru: "Куртка", tk: "Kurtka" },
  belt: { ru: "Ремень", tk: "Guşak" },
  scarf: { ru: "Шарф", tk: "Şarf" },
} as const satisfies Record<string, L10n>;

export type TypeId = keyof typeof TYPES;

export const MATERIALS = {
  cotton: { ru: "Хлопок", tk: "Pagta" },
  linen: { ru: "Лён", tk: "Zygyr" },
  wool: { ru: "Шерсть", tk: "Ýüň" },
  viscose: { ru: "Вискоза", tk: "Wiskoza" },
  leather: { ru: "Кожа", tk: "Deri" },
  synthetic: { ru: "Синтетика", tk: "Sintetika" },
} as const satisfies Record<string, L10n>;

export type MaterialId = keyof typeof MATERIALS;

/** Размерные сетки. Группа нужна фильтру каталога (одежда / костюмы / джинсы…). */
export const SIZE_GROUPS = {
  top: ["S", "M", "L", "XL", "XXL"],
  suit: ["46", "48", "50", "52", "54"],
  jeans: ["30", "31", "32", "33", "34", "36"],
  belt: ["90", "95", "100", "105"],
  one: ["one"],
} as const;

export type SizeGroupId = keyof typeof SIZE_GROUPS;

export const ONE_SIZE_LABEL: L10n = { ru: "Единый", tk: "Ýeke ölçeg" };

export function sizeGroupOf(sizeId: string): SizeGroupId {
  for (const [group, sizes] of Object.entries(SIZE_GROUPS) as [SizeGroupId, readonly string[]][]) {
    if (sizes.includes(sizeId)) return group;
  }
  return "one";
}

/** Демо-фото из архива макетов (низкое разрешение, иллюстрации — не товары SKOS). */
export const DEMO_PHOTOS: Readonly<Record<string, { width: number; height: number }>> = {
  c1: { width: 208, height: 292 },
  c2: { width: 208, height: 292 },
  c3: { width: 208, height: 292 },
  c4: { width: 208, height: 296 },
  c5: { width: 208, height: 296 },
  c6: { width: 208, height: 296 },
  c7: { width: 208, height: 296 },
  c8: { width: 208, height: 296 },
  c9: { width: 208, height: 296 },
  hc1: { width: 160, height: 164 },
  hc4: { width: 160, height: 164 },
  hc5: { width: 160, height: 164 },
  hero: { width: 528, height: 668 },
  hp1: { width: 210, height: 224 },
  hp2: { width: 208, height: 224 },
  hp3: { width: 208, height: 224 },
  hp4: { width: 210, height: 224 },
  pm: { width: 434, height: 768 },
  pr1: { width: 206, height: 188 },
  pr2: { width: 206, height: 188 },
  pr3: { width: 206, height: 188 },
  pr4: { width: 206, height: 188 },
  pt4: { width: 86, height: 118 },
  pt5: { width: 86, height: 118 },
};

export function demoPhotoUrl(key: string): string {
  return `/assets/demo/${key}.png`;
}
