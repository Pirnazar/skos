import type { CurrencyCode } from "@/domain/models/money";
import type { CategoryId, ColorId, L10n, MaterialId, TypeId } from "./dictionaries";

/**
 * ДЕМО-КАТАЛОГ SKOS (16 моделей из утверждённых макетов, skos-core.js).
 * Все цены, остатки, артикулы, составы и описания — демонстрационные (mock), не данные магазина.
 *
 * Остатки заданы по каждому варианту «цвет × размер»: stock[color][size].
 * Отсутствующий ключ = такого сочетания не существует. 0 = вариант есть, но закончился.
 * Цена в RUB указана не у всех товаров — чтобы проверить сценарий «цена для рынка неизвестна».
 */
export interface SeedProduct {
  readonly id: string;
  readonly slug: string;
  readonly category: CategoryId;
  readonly type: TypeId;
  readonly material: MaterialId;
  readonly name: L10n;
  readonly description: L10n;
  readonly composition: L10n;
  readonly care: L10n | null;
  readonly fit: L10n | null;
  /** Цена в целых основных единицах по валютам. Отсутствие валюты = цена неизвестна. */
  readonly price: Partial<Record<CurrencyCode, number>>;
  readonly compareAtPrice?: Partial<Record<CurrencyCode, number>>;
  readonly isNew: boolean;
  readonly popularity: number;
  readonly recommended: boolean;
  readonly createdAt: string;
  readonly sizes: readonly string[];
  readonly stock: Readonly<Partial<Record<ColorId, Readonly<Record<string, number>>>>>;
  readonly photos: readonly string[];
  readonly tone: string;
}

const CARE_COTTON: L10n = {
  ru: "Деликатная стирка при 30 °C. Не отбеливать. Гладить при средней температуре. (демо)",
  tk: "30 °C-de näzik ýuwmak. Agartmaly däl. Orta temperaturada ütüklemeli. (demo)",
};
const CARE_WOOL: L10n = {
  ru: "Ручная стирка при 30 °C или сухая чистка. Сушить в расправленном виде. (демо)",
  tk: "30 °C-de elde ýuwmak ýa-da gury arassalaýyş. Ýazylan görnüşde guratmaly. (demo)",
};
const CARE_LINEN: L10n = {
  ru: "Стирка при 30 °C. Гладить слегка влажным. Не отбеливать. (демо)",
  tk: "30 °C-de ýuwmak. Azajyk çygly wagtynda ütüklemeli. Agartmaly däl. (demo)",
};
const FIT_REGULAR: L10n = { ru: "Прямая", tk: "Göni" };
const FIT_SLIM: L10n = { ru: "Приталенная", tk: "Bil kesimli" };

export const SEED_PRODUCTS: readonly SeedProduct[] = [
  {
    id: "p01",
    slug: "polo-iz-trikotazhnogo-khlopka",
    category: "polo",
    type: "polo",
    material: "cotton",
    name: { ru: "Поло из трикотажного хлопка", tk: "Trikotaž pagta polo" },
    description: {
      ru: "Поло фактурной вязки с отложным воротником. Спокойный цвет и аккуратная посадка — сочетается с брюками-чинос и пиджаком.",
      tk: "Ýatyk ýakaly dokma polo. Asuda reňk we takyk biçüw — çinos balak we pijak bilen utgaşýar.",
    },
    composition: { ru: "100% хлопок (демо)", tk: "100% pagta (demo)" },
    care: CARE_COTTON,
    fit: FIT_REGULAR,
    price: { TMT: 350, RUB: 4990 },
    isNew: true,
    popularity: 1,
    recommended: true,
    createdAt: "2026-09-20T09:00:00Z",
    sizes: ["S", "M", "L", "XL", "XXL"],
    stock: {
      ecru: { S: 4, M: 6, L: 3, XL: 2, XXL: 0 },
      sand: { S: 2, M: 3, L: 1, XL: 0, XXL: 1 },
      white: { M: 5, L: 4, XL: 2 },
    },
    photos: ["pm", "c1", "hp1", "hero", "pt4", "pt5"],
    tone: "#E6E0D3",
  },
  {
    id: "p02",
    slug: "polo-iz-khlopkovogo-pike",
    category: "polo",
    type: "polo",
    material: "cotton",
    name: { ru: "Поло из хлопкового пике", tk: "Pagta pike polo" },
    description: {
      ru: "Классическое поло из плотного пике с коротким рукавом. Базовая вещь на каждый день.",
      tk: "Gysga ýeňli galyň pikeden klassyki polo. Her gün üçin esasy eşik.",
    },
    composition: { ru: "100% хлопок пике (демо)", tk: "100% pagta pike (demo)" },
    care: CARE_COTTON,
    fit: FIT_REGULAR,
    price: { TMT: 280, RUB: 3990 },
    isNew: true,
    popularity: 5,
    recommended: false,
    createdAt: "2026-09-18T09:00:00Z",
    sizes: ["S", "M", "L", "XL", "XXL"],
    stock: {
      navy: { S: 0, M: 5, L: 5, XL: 3, XXL: 1 },
      white: { S: 2, M: 3, L: 0, XL: 2, XXL: 0 },
      green: { M: 2, L: 3, XL: 1 },
    },
    photos: ["c6", "pr3"],
    tone: "#E3E3DE",
  },
  {
    id: "p03",
    slug: "rubashka-iz-lna",
    category: "shirts",
    type: "shirt",
    material: "linen",
    name: { ru: "Рубашка из льна", tk: "Zygyr köýnek" },
    description: {
      ru: "Лёгкая рубашка из льна с прямым воротником. Носится навыпуск или заправленной в брюки.",
      tk: "Göni ýakaly ýeňil zygyr köýnek. Balaga salnyp ýa-da daşyndan geýilýär.",
    },
    composition: { ru: "100% лён (демо)", tk: "100% zygyr (demo)" },
    care: CARE_LINEN,
    fit: FIT_REGULAR,
    price: { TMT: 390, RUB: 5490 },
    isNew: true,
    popularity: 2,
    recommended: true,
    createdAt: "2026-09-22T09:00:00Z",
    sizes: ["S", "M", "L", "XL", "XXL"],
    stock: {
      green: { S: 2, M: 4, L: 4, XL: 2, XXL: 1 },
      white: { S: 1, M: 3, L: 2, XL: 1, XXL: 0 },
      sand: { S: 0, M: 2, L: 2, XL: 1 },
    },
    photos: ["c2", "pr4", "hp4"],
    tone: "#DFE2DA",
  },
  {
    id: "p04",
    slug: "rubashka-oksford",
    category: "shirts",
    type: "shirt",
    material: "cotton",
    name: { ru: "Рубашка оксфорд", tk: "Oksford köýnek" },
    description: {
      ru: "Рубашка из хлопкового оксфорда с воротником на пуговицах. Подходит для офиса и выходных.",
      tk: "Düwmeli ýakaly pagta oksforddan köýnek. Ofis we dynç günleri üçin laýyk.",
    },
    composition: { ru: "100% хлопок (демо)", tk: "100% pagta (demo)" },
    care: CARE_COTTON,
    fit: FIT_SLIM,
    price: { TMT: 420, RUB: 5990 },
    isNew: false,
    popularity: 3,
    recommended: true,
    createdAt: "2026-06-10T09:00:00Z",
    sizes: ["S", "M", "L", "XL", "XXL"],
    stock: {
      sky: { S: 2, M: 4, L: 4, XL: 1, XXL: 0 },
      white: { S: 3, M: 5, L: 3, XL: 2, XXL: 1 },
    },
    photos: ["c3", "hp2", "pr1"],
    tone: "#E3E6EA",
  },
  {
    id: "p05",
    slug: "bryuki-chinos-pryamogo-kroya",
    category: "trousers",
    type: "trousers",
    material: "cotton",
    name: { ru: "Брюки-чинос прямого кроя", tk: "Göni biçüwli çinos balak" },
    description: {
      ru: "Чинос из плотного хлопкового твила с прямой штаниной и защипами. Основа образа на каждый день.",
      tk: "Göni balakly we büküşli galyň pagta twilden çinos. Her günki obrazyň esasy.",
    },
    composition: { ru: "98% хлопок, 2% эластан (демо)", tk: "98% pagta, 2% elastan (demo)" },
    care: CARE_COTTON,
    fit: FIT_REGULAR,
    price: { TMT: 480, RUB: 6490 },
    isNew: false,
    popularity: 4,
    recommended: true,
    createdAt: "2026-05-14T09:00:00Z",
    sizes: ["46", "48", "50", "52", "54"],
    stock: {
      sand: { "46": 3, "48": 5, "50": 4, "52": 2, "54": 0 },
      graphite: { "46": 1, "48": 2, "50": 3, "52": 1, "54": 1 },
      olive: { "48": 2, "50": 1, "52": 0 },
    },
    photos: ["c4", "hp3", "pr2"],
    tone: "#DDD5C5",
  },
  {
    id: "p06",
    slug: "dzhinsy-pryamogo-kroya",
    category: "trousers",
    type: "jeans",
    material: "cotton",
    name: { ru: "Джинсы прямого кроя", tk: "Göni biçüwli jins" },
    description: {
      ru: "Джинсы из плотного денима классического прямого кроя со средней посадкой.",
      tk: "Orta oturymly klassyki göni biçüwli galyň deniminden jins.",
    },
    composition: { ru: "100% хлопок, деним (демо)", tk: "100% pagta, denim (demo)" },
    care: CARE_COTTON,
    fit: FIT_REGULAR,
    price: { TMT: 450, RUB: 5990 },
    isNew: false,
    popularity: 6,
    recommended: false,
    createdAt: "2026-04-02T09:00:00Z",
    sizes: ["30", "31", "32", "33", "34", "36"],
    stock: {
      indigo: { "30": 2, "31": 3, "32": 5, "33": 3, "34": 2, "36": 1 },
      graphite: { "30": 0, "31": 1, "32": 2, "33": 1, "34": 0 },
    },
    photos: ["c7"],
    tone: "#D8D9D6",
  },
  {
    id: "p07",
    slug: "pidzhak-odnobortnyi",
    category: "suits",
    type: "blazer",
    material: "wool",
    name: { ru: "Пиджак однобортный", tk: "Bir hatar düwmeli pijak" },
    description: {
      ru: "Однобортный пиджак на двух пуговицах с мягким плечом. Носится с брюками костюма или с джинсами.",
      tk: "Ýumşak egnli iki düwmeli bir hatar pijak. Kostýum balagy ýa-da jins bilen geýilýär.",
    },
    composition: { ru: "70% шерсть, 30% полиэстер (демо)", tk: "70% ýüň, 30% poliester (demo)" },
    care: CARE_WOOL,
    fit: FIT_SLIM,
    price: { TMT: 950, RUB: 12990 },
    isNew: true,
    popularity: 8,
    recommended: true,
    createdAt: "2026-09-25T09:00:00Z",
    sizes: ["46", "48", "50", "52"],
    stock: {
      black: { "46": 0, "48": 2, "50": 1, "52": 0 },
      sand: { "46": 1, "48": 1, "50": 2 },
    },
    photos: ["c5"],
    tone: "#D6D7D1",
  },
  {
    id: "p08",
    slug: "kostyum-iz-shersti",
    category: "suits",
    type: "suit",
    material: "wool",
    name: { ru: "Костюм из шерсти", tk: "Ýüň kostýum" },
    description: {
      ru: "Костюм-двойка из шерстяной ткани: однобортный пиджак и брюки прямого кроя.",
      tk: "Ýüň matadan iki bölekli kostýum: bir hatar pijak we göni biçüwli balak.",
    },
    composition: { ru: "100% шерсть (демо)", tk: "100% ýüň (demo)" },
    care: CARE_WOOL,
    fit: FIT_REGULAR,
    // Цена в RUB намеренно отсутствует: проверка сценария «цена для рынка неизвестна».
    price: { TMT: 2490 },
    isNew: false,
    popularity: 10,
    recommended: false,
    createdAt: "2026-03-11T09:00:00Z",
    sizes: ["46", "48", "50", "52", "54"],
    stock: {
      navy: { "46": 1, "48": 3, "50": 3, "52": 2, "54": 1 },
      graphite: { "48": 1, "50": 2, "52": 1 },
    },
    photos: ["hc1"],
    tone: "#D3D5D0",
  },
  {
    id: "p09",
    slug: "dzhemper-iz-khlopka",
    category: "knitwear",
    type: "jumper",
    material: "cotton",
    name: { ru: "Джемпер из хлопка", tk: "Pagta jemper" },
    description: {
      ru: "Джемпер мелкой вязки с круглым вырезом. Удобен как самостоятельный слой и под пиджак.",
      tk: "Tegelek boýunly inçe dokma jemper. Aýratyn ýa-da pijagyň aşagyndan geýmek amatly.",
    },
    composition: { ru: "100% хлопок (демо)", tk: "100% pagta (demo)" },
    care: CARE_COTTON,
    fit: FIT_REGULAR,
    price: { TMT: 460, RUB: 6290 },
    isNew: true,
    popularity: 7,
    recommended: false,
    createdAt: "2026-09-28T09:00:00Z",
    sizes: ["S", "M", "L", "XL"],
    stock: {
      green: { S: 3, M: 4, L: 4, XL: 2 },
      sand: { S: 1, M: 2, L: 3, XL: 0 },
      grey: { M: 2, L: 2, XL: 1 },
    },
    photos: ["c8"],
    tone: "#D9DDD6",
  },
  {
    id: "p10",
    slug: "kurtka-rubashka-iz-tvila",
    category: "outerwear",
    type: "jacket",
    material: "cotton",
    name: { ru: "Куртка-рубашка из твила", tk: "Twil köýnek-kurtka" },
    description: {
      ru: "Куртка-рубашка из плотного хлопкового твила с накладными карманами. Лёгкий верхний слой на межсезонье.",
      tk: "Daşky jübüli galyň pagta twilden köýnek-kurtka. Möwsüm arasy üçin ýeňil daşky gat.",
    },
    composition: { ru: "100% хлопок (демо)", tk: "100% pagta (demo)" },
    care: CARE_COTTON,
    fit: FIT_REGULAR,
    price: { TMT: 680, RUB: 8990 },
    isNew: true,
    popularity: 9,
    recommended: true,
    createdAt: "2026-09-30T09:00:00Z",
    sizes: ["S", "M", "L", "XL"],
    stock: {
      olive: { S: 2, M: 3, L: 2, XL: 0 },
      navy: { S: 1, M: 1, L: 2, XL: 1 },
    },
    photos: ["c9"],
    tone: "#DCD3C6",
  },
  {
    id: "p11",
    slug: "kardigan-na-pugovitsakh",
    category: "knitwear",
    type: "cardigan",
    material: "wool",
    name: { ru: "Кардиган на пуговицах", tk: "Düwmeli kardigan" },
    description: {
      ru: "Кардиган из мягкой шерстяной пряжи с V-образным вырезом и пуговицами.",
      tk: "V görnüşli boýunly we düwmeli ýumşak ýüň ýüplükden kardigan.",
    },
    composition: { ru: "80% шерсть, 20% полиамид (демо)", tk: "80% ýüň, 20% poliamid (demo)" },
    care: CARE_WOOL,
    fit: FIT_REGULAR,
    price: { TMT: 620, RUB: 8490 },
    // Старая цена задана данными — карточка покажет скидку.
    compareAtPrice: { TMT: 720, RUB: 9990 },
    isNew: false,
    popularity: 12,
    recommended: false,
    createdAt: "2026-02-01T09:00:00Z",
    sizes: ["S", "M", "L", "XL"],
    stock: {
      sand: { S: 1, M: 2, L: 2, XL: 1 },
      ecru: { S: 0, M: 1, L: 1, XL: 0 },
    },
    photos: ["hc4"],
    tone: "#E4DDD0",
  },
  {
    id: "p12",
    slug: "rubashka-iz-viskozy",
    category: "shirts",
    type: "shirt",
    material: "viscose",
    name: { ru: "Рубашка из вискозы", tk: "Wiskoza köýnek" },
    description: {
      ru: "Струящаяся рубашка из вискозы с отложным воротником. Для тёплых вечеров и встреч.",
      tk: "Ýatyk ýakaly akýan wiskoza köýnek. Ýyly agşamlar we duşuşyklar üçin.",
    },
    composition: { ru: "100% вискоза (демо)", tk: "100% wiskoza (demo)" },
    care: CARE_LINEN,
    fit: FIT_REGULAR,
    price: { TMT: 410, RUB: 5790 },
    isNew: false,
    popularity: 11,
    recommended: false,
    createdAt: "2026-05-30T09:00:00Z",
    sizes: ["S", "M", "L", "XL", "XXL"],
    stock: {
      navy: { S: 2, M: 3, L: 3, XL: 2, XXL: 1 },
    },
    photos: ["hc5"],
    tone: "#D7D8DA",
  },
  {
    id: "p13",
    slug: "futbolka-iz-plotnogo-khlopka",
    category: "polo",
    type: "tee",
    material: "cotton",
    name: { ru: "Футболка из плотного хлопка", tk: "Galyň pagta futbolka" },
    description: {
      ru: "Футболка из плотного хлопкового джерси с круглым вырезом. Держит форму после стирок.",
      tk: "Tegelek boýunly galyň pagta jersiden futbolka.",
    },
    composition: { ru: "100% хлопок (демо)", tk: "100% pagta (demo)" },
    care: CARE_COTTON,
    fit: FIT_REGULAR,
    price: { TMT: 190, RUB: 2490 },
    compareAtPrice: { TMT: 240 },
    isNew: false,
    popularity: 13,
    recommended: false,
    createdAt: "2026-01-15T09:00:00Z",
    sizes: ["S", "M", "L", "XL", "XXL"],
    stock: {
      white: { S: 6, M: 8, L: 8, XL: 4, XXL: 2 },
      graphite: { S: 3, M: 5, L: 5, XL: 2, XXL: 1 },
      sand: { S: 2, M: 3, L: 3, XL: 1 },
    },
    photos: [],
    tone: "#E8E5DE",
  },
  {
    id: "p14",
    slug: "kurtka-bomber",
    category: "outerwear",
    type: "jacket",
    material: "synthetic",
    name: { ru: "Куртка-бомбер", tk: "Bomber kurtka" },
    description: {
      ru: "Бомбер на молнии с трикотажными манжетами и воротником.",
      tk: "Trikotaž manžetli we ýakaly ýyldyrymly bomber.",
    },
    composition: { ru: "100% полиэстер, подкладка — полиэстер (демо)", tk: "100% poliester, astary — poliester (demo)" },
    care: null,
    fit: FIT_REGULAR,
    price: { TMT: 990 },
    isNew: false,
    popularity: 15,
    recommended: false,
    createdAt: "2025-11-20T09:00:00Z",
    sizes: ["S", "M", "L", "XL"],
    // Полностью распродан — проверка состояния «нет в наличии».
    stock: {
      olive: { S: 0, M: 0, L: 0, XL: 0 },
      black: { S: 0, M: 0, L: 0, XL: 0 },
    },
    photos: [],
    tone: "#D7D8CF",
  },
  {
    id: "p15",
    slug: "kozhanyi-remen",
    category: "accessories",
    type: "belt",
    material: "leather",
    name: { ru: "Кожаный ремень", tk: "Deri guşak" },
    description: {
      ru: "Ремень из гладкой кожи с металлической пряжкой. Ширина 3,5 см (демо).",
      tk: "Metal toky bilen tekiz deriden guşak. Ini 3,5 sm (demo).",
    },
    composition: { ru: "Натуральная кожа (демо)", tk: "Tebigy deri (demo)" },
    care: null,
    fit: null,
    price: { TMT: 180 },
    isNew: false,
    popularity: 14,
    recommended: false,
    createdAt: "2025-10-05T09:00:00Z",
    sizes: ["90", "95", "100", "105"],
    stock: {
      brown: { "90": 5, "95": 5, "100": 4, "105": 2 },
      black: { "90": 2, "95": 3, "100": 3, "105": 1 },
    },
    photos: [],
    tone: "#DED6CB",
  },
  {
    id: "p16",
    slug: "sharf-iz-shersti",
    category: "accessories",
    type: "scarf",
    material: "wool",
    name: { ru: "Шарф из шерсти", tk: "Ýüň şarf" },
    description: {
      ru: "Мягкий шарф из шерстяной пряжи. Размер 180 × 30 см (демо).",
      tk: "Ýüň ýüplükden ýumşak şarf. Ölçegi 180 × 30 sm (demo).",
    },
    composition: { ru: "100% шерсть (демо)", tk: "100% ýüň (demo)" },
    care: CARE_WOOL,
    fit: null,
    price: { TMT: 240 },
    isNew: false,
    popularity: 16,
    recommended: false,
    createdAt: "2025-12-01T09:00:00Z",
    sizes: ["one"],
    stock: {
      sand: { one: 6 },
      grey: { one: 2 },
      green: { one: 0 },
    },
    photos: [],
    tone: "#E2DCCF",
  },
];

/** Демо-таблицы размеров (см). Значения не являются утверждённой размерной сеткой SKOS. */
export const SIZE_CHARTS = {
  top: {
    columns: {
      ru: ["Размер", "Обхват груди", "Обхват талии", "Длина рукава", "Рост"],
      tk: ["Ölçeg", "Döş aýlawy", "Bil aýlawy", "Ýeň uzynlygy", "Boý"],
    },
    rows: {
      S: ["96", "82", "62", "170–176"],
      M: ["100", "86", "63", "176–182"],
      L: ["104", "90", "64", "176–182"],
      XL: ["108", "94", "65", "182–188"],
      XXL: ["112", "98", "66", "182–188"],
    },
  },
  suit: {
    columns: {
      ru: ["Размер", "Обхват груди", "Обхват талии", "Длина рукава", "Рост"],
      tk: ["Ölçeg", "Döş aýlawy", "Bil aýlawy", "Ýeň uzynlygy", "Boý"],
    },
    rows: {
      "46": ["92", "80", "62", "170–176"],
      "48": ["96", "84", "63", "176–182"],
      "50": ["100", "88", "64", "176–182"],
      "52": ["104", "92", "65", "182–188"],
      "54": ["108", "96", "65", "182–188"],
    },
  },
  jeans: {
    columns: { ru: ["Размер (W)", "Обхват талии", "Обхват бёдер"], tk: ["Ölçeg (W)", "Bil aýlawy", "Bud aýlawy"] },
    rows: {
      "30": ["76", "94"],
      "31": ["79", "96"],
      "32": ["81", "99"],
      "33": ["84", "101"],
      "34": ["86", "104"],
      "36": ["91", "109"],
    },
  },
} as const;
