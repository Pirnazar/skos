"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";
import { z } from "zod";
import { WARDROBE_ROLES, type SavedLook, type SavedLookItem } from "@/domain/models/wardrobe";
import { safeLocalStorage } from "@/stores/persist-utils";

/**
 * Образы гостя — только в этом браузере: ID вариантов и название, без цен, фото и персональных данных.
 * После входа переносятся в аккаунт (idempotent по clientRef) и удаляются отсюда.
 */
export const LOOKS_STORAGE_KEY = "skos-wardrobe-looks";
export const LOOKS_STORAGE_VERSION = 1;
export const MAX_LOCAL_LOOKS = 20;

export interface LocalLook {
  readonly id: string;
  readonly name: string;
  readonly items: readonly SavedLookItem[];
  readonly createdAt: string;
}

const itemSchema = z.object({
  productId: z.string().min(1).max(120),
  variantId: z.string().min(1).max(120),
  role: z.enum(WARDROBE_ROLES),
});
const lookSchema = z.object({
  id: z.string().min(1).max(64),
  name: z.string().min(1).max(80),
  items: z.array(itemSchema).min(1).max(4),
  createdAt: z.string().max(40),
});

/** Безопасное чтение: битые записи отбрасываются, остальные сохраняются. */
export function parsePersistedLooks(value: unknown): LocalLook[] {
  const state = z.object({ looks: z.array(z.unknown()).max(100) }).safeParse(value);
  if (!state.success) return [];
  return state.data.looks
    .flatMap((raw) => {
      const parsed = lookSchema.safeParse(raw);
      return parsed.success ? [parsed.data] : [];
    })
    .slice(0, MAX_LOCAL_LOOKS);
}

export function toSavedLook(look: LocalLook): SavedLook {
  return { ...look, previewUrl: null, source: "local" };
}

interface LooksState {
  looks: LocalLook[];
  hydrated: boolean;
  add: (name: string, items: readonly SavedLookItem[]) => LocalLook;
  remove: (id: string) => void;
  removeMany: (ids: readonly string[]) => void;
}

export const useLocalLooks = create<LooksState>()(
  persist(
    (set, get) => ({
      looks: [],
      hydrated: false,
      add: (name, items) => {
        const look: LocalLook = {
          id: `local-${crypto.randomUUID()}`,
          name: name.slice(0, 80),
          items: [...items],
          createdAt: new Date().toISOString(),
        };
        set({ looks: [look, ...get().looks].slice(0, MAX_LOCAL_LOOKS) });
        return look;
      },
      remove: (id) => set({ looks: get().looks.filter((l) => l.id !== id) }),
      removeMany: (ids) => set({ looks: get().looks.filter((l) => !ids.includes(l.id)) }),
    }),
    {
      name: LOOKS_STORAGE_KEY,
      version: LOOKS_STORAGE_VERSION,
      storage: safeLocalStorage(),
      skipHydration: true,
      partialize: (state) => ({ looks: state.looks }),
      migrate: (persisted) => ({ looks: parsePersistedLooks(persisted) }),
      merge: (persisted, current) => ({ ...current, looks: parsePersistedLooks(persisted) }),
      onRehydrateStorage: () => () => {
        useLocalLooks.setState({ hydrated: true });
      },
    },
  ),
);
