import type { CartItem } from "../models/cart";

/**
 * Чистые операции над позициями корзины. Используются Zustand-store и покрыты unit-тестами.
 *
 * Правила:
 * - позиция уникальна по variantId; повторное добавление того же варианта увеличивает количество;
 * - другой цвет/размер = другой variantId = отдельная позиция;
 * - количество никогда не превышает известный остаток и не бывает меньше 1.
 */

export const MAX_QUANTITY_PER_LINE = 99;

export type AddOutcome =
  /** Новая позиция. */
  | "added"
  /** Количество существующей позиции увеличено. */
  | "merged"
  /** Добавлено, но меньше запрошенного — упёрлись в остаток. */
  | "limited"
  /** Ничего не добавлено: нет остатка или в корзине уже максимум. */
  | "rejected";

export interface AddResult {
  readonly items: CartItem[];
  readonly outcome: AddOutcome;
  /** Итоговое количество этой позиции в корзине. */
  readonly quantity: number;
  /** Сколько единиц реально добавлено. */
  readonly added: number;
}

export interface AddInput {
  readonly variantId: string;
  readonly productId: string;
  readonly quantity: number;
  /** Известный доступный остаток варианта. */
  readonly available: number;
}

function clampMax(available: number): number {
  return Math.max(0, Math.min(Math.floor(available), MAX_QUANTITY_PER_LINE));
}

export function addLine(items: readonly CartItem[], input: AddInput, now: number = Date.now()): AddResult {
  const requested = Math.floor(input.quantity);
  const max = clampMax(input.available);
  const index = items.findIndex((item) => item.variantId === input.variantId);
  const current = index >= 0 ? (items[index]?.quantity ?? 0) : 0;

  if (requested < 1 || max < 1 || current >= max) {
    return { items: [...items], outcome: "rejected", quantity: current, added: 0 };
  }

  const next = Math.min(max, current + requested);
  const added = next - current;
  const limited = added < requested;

  if (index >= 0) {
    const updated = items.map((item, i) => (i === index ? { ...item, quantity: next } : item));
    return { items: updated, outcome: limited ? "limited" : "merged", quantity: next, added };
  }

  const line: CartItem = { variantId: input.variantId, productId: input.productId, quantity: next, addedAt: now };
  return { items: [...items, line], outcome: limited ? "limited" : "added", quantity: next, added };
}

export function setLineQuantity(
  items: readonly CartItem[],
  variantId: string,
  quantity: number,
  available?: number,
): CartItem[] {
  const max = available === undefined ? MAX_QUANTITY_PER_LINE : clampMax(available);
  return items.flatMap((item) => {
    if (item.variantId !== variantId) return [item];
    // Нет остатка — позицию не трогаем: валидация корзины покажет «нет в наличии».
    if (max < 1) return [item];
    const next = Math.min(Math.max(1, Math.floor(quantity)), max);
    return [{ ...item, quantity: next }];
  });
}

export function removeLine(items: readonly CartItem[], variantId: string): CartItem[] {
  return items.filter((item) => item.variantId !== variantId);
}

/**
 * Смена варианта позиции (например, другой размер в корзине).
 * Проверяет остаток нового варианта; если новый вариант уже в корзине — позиции объединяются.
 */
export function changeLineVariant(
  items: readonly CartItem[],
  fromVariantId: string,
  toVariantId: string,
  toAvailable: number,
): { items: CartItem[]; outcome: "changed" | "merged" | "limited" | "rejected" } {
  const from = items.find((item) => item.variantId === fromVariantId);
  if (!from || fromVariantId === toVariantId) return { items: [...items], outcome: "rejected" };
  const max = clampMax(toAvailable);
  if (max < 1) return { items: [...items], outcome: "rejected" };

  const existing = items.find((item) => item.variantId === toVariantId);
  const desired = from.quantity + (existing?.quantity ?? 0);
  const quantity = Math.min(desired, max);
  const outcome = quantity < desired ? "limited" : existing ? "merged" : "changed";

  const result: CartItem[] = [];
  for (const item of items) {
    if (item.variantId === toVariantId) continue;
    if (item.variantId === fromVariantId) {
      result.push({ ...item, variantId: toVariantId, quantity });
      continue;
    }
    result.push(item);
  }
  return { items: result, outcome };
}

/** Нормализация после чтения из хранилища: объединяет дубликаты, отбрасывает мусор. */
export function normalizeLines(items: readonly CartItem[]): CartItem[] {
  const byVariant = new Map<string, CartItem>();
  for (const item of items) {
    if (!item.variantId || !item.productId || !Number.isFinite(item.quantity) || item.quantity < 1) continue;
    const prev = byVariant.get(item.variantId);
    const quantity = Math.min(MAX_QUANTITY_PER_LINE, Math.floor(item.quantity) + (prev?.quantity ?? 0));
    byVariant.set(item.variantId, { ...(prev ?? item), quantity });
  }
  return [...byVariant.values()];
}

export function totalQuantity(items: readonly CartItem[]): number {
  return items.reduce((acc, item) => acc + item.quantity, 0);
}
