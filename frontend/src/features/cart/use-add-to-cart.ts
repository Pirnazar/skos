"use client";

import { useCallback } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { useI18n } from "@/i18n/client";
import { useCartStore } from "@/stores/cart-store";
import { ROUTES } from "@/config/navigation";
import type { AddResult } from "@/domain/services/cart-lines";

export interface AddToCartInput {
  readonly productId: string;
  readonly variantId: string;
  readonly quantity: number;
  /** Известный остаток варианта (окончательная проверка — при валидации корзины). */
  readonly available: number;
  readonly productName: string;
  readonly colorName: string;
  readonly sizeLabel: string;
}

/** Добавление в корзину с понятным подтверждением: счётчик в шапке обновляется сразу. */
export function useAddToCart() {
  const add = useCartStore((s) => s.add);
  const router = useRouter();
  const { t, f, href } = useI18n();

  return useCallback(
    (input: AddToCartInput): AddResult => {
      const result = add({
        productId: input.productId,
        variantId: input.variantId,
        quantity: input.quantity,
        available: input.available,
      });
      const description = `${input.productName} · ${input.colorName} · ${input.sizeLabel}`;
      const action = { label: t.common.toCart, onClick: () => router.push(href(ROUTES.cart)) };
      if (result.outcome === "rejected") {
        toast.error(t.cart.rejected, { description });
      } else if (result.outcome === "limited") {
        toast(f(t.cart.limited, { n: result.added }), { description, action });
      } else {
        toast(result.outcome === "merged" ? t.cart.merged : t.cart.added, { description, action });
      }
      return result;
    },
    [add, f, href, router, t],
  );
}
