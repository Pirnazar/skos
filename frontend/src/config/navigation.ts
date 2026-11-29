/** Навигация магазина. Пути без префикса языка — он добавляется через localePath(). */

export const HEADER_CATEGORY_SLUGS = ["suits", "shirts", "polo", "trousers", "knitwear"] as const;
export type HeaderCategorySlug = (typeof HEADER_CATEGORY_SLUGS)[number];

export const ROUTES = {
  home: "/",
  catalog: "/catalog",
  newArrivals: "/catalog?new=1&sort=new",
  category: (slug: string) => `/catalog?category=${encodeURIComponent(slug)}`,
  product: (slug: string) => `/product/${encodeURIComponent(slug)}`,
  favorites: "/favorites",
  cart: "/cart",
  checkout: "/checkout",
  orderSuccess: (id: string) => `/order/success?order=${encodeURIComponent(id)}`,
  orderFailed: "/order/success?status=failed",
  about: "/about",
  delivery: "/delivery",
  payment: "/payment",
  returns: "/returns",
  contacts: "/contacts",
  privacy: "/privacy",
  terms: "/terms",
  personalDataConsent: "/personal-data-consent",
  account: "/account",
  virtualWardrobe: "/virtual-wardrobe",
  tryOnProduct: (productId: string, colorId?: string | null) =>
    `/virtual-wardrobe?product=${encodeURIComponent(productId)}${colorId ? `&color=${encodeURIComponent(colorId)}` : ""}`,
} as const;

export type ContentPageKey = "about" | "delivery" | "payment" | "returns" | "contacts" | "privacy" | "terms" | "personalDataConsent";

export const CUSTOMER_LINKS: readonly ContentPageKey[] = ["delivery", "payment", "returns", "contacts"];
export const LEGAL_LINKS: readonly ContentPageKey[] = ["privacy", "terms", "personalDataConsent"];
