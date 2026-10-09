"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";
import { z } from "zod";
import { safeLocalStorage } from "./persist-utils";

/**
 * Избранное гостя: только ID товаров. Актуальные данные (цена, наличие) берутся из
 * ProductRepository через /api/products. Позже — синхронизация с аккаунтом (merge списков).
 */
export const FAVORITES_STORAGE_KEY = "skos-favorites";
export const FAVORITES_STORAGE_VERSION = 1;
const MAX_FAVORITES = 96;

const persistedSchema = z.object({ ids: z.array(z.string().min(1).max(120)).max(500) });

export function parsePersistedFavorites(value: unknown): string[] {
  const parsed = persistedSchema.safeParse(value);
  return parsed.success ? [...new Set(parsed.data.ids)].slice(0, MAX_FAVORITES) : [];
}

interface FavoritesState {
  ids: string[];
  hydrated: boolean;
  toggle: (productId: string) => boolean;
  remove: (productId: string) => void;
  /** Убирает ID товаров, которых больше нет в каталоге. */
  prune: (existingIds: readonly string[]) => void;
  clear: () => void;
}

export const useFavoritesStore = create<FavoritesState>()(
  persist(
    (set, get) => ({
      ids: [],
      hydrated: false,
      toggle: (productId) => {
        const ids = get().ids;
        const isOn = ids.includes(productId);
        set({ ids: isOn ? ids.filter((id) => id !== productId) : [productId, ...ids].slice(0, MAX_FAVORITES) });
        return !isOn;
      },
      remove: (productId) => set({ ids: get().ids.filter((id) => id !== productId) }),
      prune: (existingIds) => {
        const keep = new Set(existingIds);
        const ids = get().ids.filter((id) => keep.has(id));
        if (ids.length !== get().ids.length) set({ ids });
      },
      clear: () => set({ ids: [] }),
    }),
    {
      name: FAVORITES_STORAGE_KEY,
      version: FAVORITES_STORAGE_VERSION,
      storage: safeLocalStorage(),
      skipHydration: true,
      partialize: (state) => ({ ids: state.ids }),
      migrate: (persisted) => ({ ids: parsePersistedFavorites(persisted) }),
      merge: (persisted, current) => ({ ...current, ids: parsePersistedFavorites(persisted) }),
      onRehydrateStorage: () => () => {
        useFavoritesStore.setState({ hydrated: true });
      },
    },
  ),
);

export function useIsFavorite(productId: string): boolean {
  return useFavoritesStore((s) => s.hydrated && s.ids.includes(productId));
}

export function useFavoritesCount(): number {
  return useFavoritesStore((s) => (s.hydrated ? s.ids.length : 0));
}
