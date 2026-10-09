"use client";

import { useEffect, useMemo } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useI18n } from "@/i18n/client";
import { useMarket } from "@/features/market/market-context";
import { storefrontApi } from "@/lib/api-client";
import { useCartStore } from "@/stores/cart-store";

/**
 * Актуальные цены и остатки позиций корзины (CartValidationService через BFF).
 * Если остаток уменьшился — количество в корзине синхронизируется автоматически.
 */
export function useCartValidation() {
  const { locale } = useI18n();
  const { market } = useMarket();
  const hydrated = useCartStore((s) => s.hydrated);
  const items = useCartStore((s) => s.items);
  const applyValidation = useCartStore((s) => s.applyValidation);
  const lines = useMemo(() => items.map((i) => ({ variantId: i.variantId, quantity: i.quantity })), [items]);

  const query = useQuery({
    queryKey: ["cart-validation", locale, market.code, lines],
    queryFn: ({ signal }) => storefrontApi.validateCart(lines, locale, signal),
    enabled: hydrated && lines.length > 0,
    placeholderData: keepPreviousData,
    staleTime: 15_000,
  });

  useEffect(() => {
    if (query.data && !query.isPlaceholderData) applyValidation(query.data.lines);
  }, [query.data, query.isPlaceholderData, applyValidation]);

  return { ...query, hydrated, items, lines };
}
