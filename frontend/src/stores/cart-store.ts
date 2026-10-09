"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";
import { z } from "zod";
import type { CartItem, ValidatedCartLine } from "@/domain/models/cart";
import {
  addLine,
  changeLineVariant,
  normalizeLines,
  removeLine,
  setLineQuantity,
  type AddInput,
  type AddResult,
} from "@/domain/services/cart-lines";
import { safeLocalStorage } from "./persist-utils";

/**
 * Корзина гостя. В localStorage сохраняются ТОЛЬКО variantId, productId, количество и время добавления.
 * Цены, названия и остатки не кэшируются — их возвращает валидация корзины (/api/cart/validate).
 * Схема версионирована: при изменении формата повысьте CART_STORAGE_VERSION и добавьте migrate.
 */
export const CART_STORAGE_KEY = "skos-cart";
export const CART_STORAGE_VERSION = 1;

const persistedItemSchema = z.object({
  variantId: z.string().min(1).max(120),
  productId: z.string().min(1).max(120),
  quantity: z.number().int().min(1).max(99),
  addedAt: z.number().int().nonnegative().catch(0),
});

const persistedStateSchema = z.object({ items: z.array(z.unknown()).max(100) });

/** Безопасное чтение: отбрасываем битые позиции вместо падения всей корзины. */
export function parsePersistedCart(value: unknown): CartItem[] {
  const state = persistedStateSchema.safeParse(value);
  if (!state.success) return [];
  const items = state.data.items.flatMap((raw) => {
    const parsed = persistedItemSchema.safeParse(raw);
    return parsed.success ? [parsed.data] : [];
  });
  return normalizeLines(items);
}

export type ChangeVariantOutcome = ReturnType<typeof changeLineVariant>["outcome"];

interface CartState {
  items: CartItem[];
  hydrated: boolean;
  add: (input: AddInput) => AddResult;
  setQuantity: (variantId: string, quantity: number, available?: number) => void;
  remove: (variantId: string) => { item: CartItem; index: number } | null;
  restore: (item: CartItem, index: number) => void;
  changeVariant: (fromVariantId: string, toVariantId: string, available: number) => ChangeVariantOutcome;
  /** Синхронизация с результатом валидации: количество уменьшается до доступного остатка. */
  applyValidation: (lines: readonly ValidatedCartLine[]) => void;
  clear: () => void;
}

export const useCartStore = create<CartState>()(
  persist(
    (set, get) => ({
      items: [],
      hydrated: false,
      add: (input) => {
        const result = addLine(get().items, input);
        if (result.outcome !== "rejected") set({ items: result.items });
        return result;
      },
      setQuantity: (variantId, quantity, available) =>
        set({ items: setLineQuantity(get().items, variantId, quantity, available) }),
      remove: (variantId) => {
        const items = get().items;
        const index = items.findIndex((i) => i.variantId === variantId);
        const item = items[index];
        if (!item) return null;
        set({ items: removeLine(items, variantId) });
        return { item, index };
      },
      restore: (item, index) => {
        const items = get().items.filter((i) => i.variantId !== item.variantId);
        items.splice(Math.min(index, items.length), 0, item);
        set({ items: normalizeLines(items) });
      },
      changeVariant: (from, to, available) => {
        const result = changeLineVariant(get().items, from, to, available);
        if (result.outcome !== "rejected") set({ items: result.items });
        return result.outcome;
      },
      applyValidation: (lines) => {
        const adjustments = new Map(
          lines.filter((l) => l.status === "quantity_adjusted" && l.quantity > 0).map((l) => [l.variantId, l.quantity]),
        );
        if (adjustments.size === 0) return;
        set({
          items: get().items.map((item) => {
            const quantity = adjustments.get(item.variantId);
            return quantity !== undefined && quantity < item.quantity ? { ...item, quantity } : item;
          }),
        });
      },
      clear: () => set({ items: [] }),
    }),
    {
      name: CART_STORAGE_KEY,
      version: CART_STORAGE_VERSION,
      storage: safeLocalStorage(),
      skipHydration: true,
      partialize: (state) => ({ items: state.items }),
      migrate: (persisted) => ({ items: parsePersistedCart(persisted) }),
      merge: (persisted, current) => ({ ...current, items: parsePersistedCart(persisted) }),
      onRehydrateStorage: () => () => {
        useCartStore.setState({ hydrated: true });
      },
    },
  ),
);

/** Количество товаров для счётчика в шапке. До гидратации — 0 (без hydration mismatch). */
export function useCartCount(): number {
  return useCartStore((s) => (s.hydrated ? s.items.reduce((acc, i) => acc + i.quantity, 0) : 0));
}

export function useCartQuantityOf(variantId: string | null): number {
  return useCartStore((s) => (variantId ? (s.items.find((i) => i.variantId === variantId)?.quantity ?? 0) : 0));
}
