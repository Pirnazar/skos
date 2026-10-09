"use client";

import { useCallback, useOptimistic, useTransition } from "react";
import { usePathname, useRouter } from "next/navigation";
import { catalogHref, type CatalogUrlState } from "./url-state";

/**
 * Изменение фильтров = переход на новый URL. Сервер заново получает данные каталога,
 * а переход идёт в transition: текущая выдача остаётся на экране (с индикатором) до ответа.
 * Состояние фильтров обновляется оптимистично — чекбоксы и чипы реагируют сразу.
 */
export function useCatalogNavigation(current: CatalogUrlState) {
  const router = useRouter();
  const pathname = usePathname();
  const [isPending, startTransition] = useTransition();
  const [state, setOptimisticState] = useOptimistic(current);

  const go = useCallback(
    (next: CatalogUrlState) => {
      startTransition(() => {
        setOptimisticState(next);
        router.push(catalogHref(pathname, next), { scroll: false });
      });
    },
    [pathname, router, setOptimisticState],
  );

  const navigate = useCallback(
    (patch: Partial<CatalogUrlState>, options: { resetPage?: boolean } = {}) => {
      const next: CatalogUrlState = { ...state, ...patch };
      if (options.resetPage !== false && !("page" in patch)) next.page = 1;
      go(next);
    },
    [go, state],
  );

  const toggleValue = useCallback(
    (key: "categories" | "sizes" | "colors" | "materials", value: string) => {
      const list = state[key] ?? [];
      navigate({ [key]: list.includes(value) ? list.filter((v) => v !== value) : [...list, value] });
    },
    [state, navigate],
  );

  const reset = useCallback(() => go({ sort: state.sort }), [go, state.sort]);

  return { state, navigate, toggleValue, reset, isPending };
}
