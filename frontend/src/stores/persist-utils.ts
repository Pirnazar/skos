import { createJSONStorage, type StateStorage } from "zustand/middleware";

/**
 * localStorage, который не падает: приватный режим, запрет cookies/storage, переполнение квоты.
 * На сервере возвращает no-op хранилище.
 */
const noopStorage: StateStorage = {
  getItem: () => null,
  setItem: () => undefined,
  removeItem: () => undefined,
};

export function safeLocalStorage() {
  return createJSONStorage(() => {
    if (typeof window === "undefined") return noopStorage;
    try {
      const probe = "__skos_probe__";
      window.localStorage.setItem(probe, "1");
      window.localStorage.removeItem(probe);
      return window.localStorage;
    } catch {
      return noopStorage;
    }
  });
}
