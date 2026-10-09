/**
 * Визуальный контент главной страницы (не товарные данные).
 * Сейчас — демо-иллюстрации из архива макетов; замените собственной съёмкой SKOS.
 */
export const homeContent = {
  hero: { src: "/assets/demo/hero.png", width: 528, height: 668, isDemo: true },
  banner: { src: "/assets/demo/pm.png", width: 434, height: 768, isDemo: true },
  about: { src: "/assets/demo/c8.png", width: 208, height: 296, isDemo: true },
  /** Вкладки блока «Новинки»: группы категорий. */
  newTabs: {
    tops: ["shirts", "polo"],
    bottoms: ["trousers", "suits"],
    layers: ["outerwear", "knitwear"],
  },
} as const;
