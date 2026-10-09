"use client";

import { useEffect, useState, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "sonner";
import type { MarketCode } from "@/domain/models/common";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries/ru";
import { I18nProvider } from "@/i18n/client";
import { MarketProvider } from "@/features/market/market-context";
import { CART_STORAGE_KEY, useCartStore } from "@/stores/cart-store";
import { FAVORITES_STORAGE_KEY, useFavoritesStore } from "@/stores/favorites-store";
import { isDataSourceErrorLike } from "@/lib/api-client";

/** Гидратация localStorage-сторов после монтирования + синхронизация между вкладками. */
function StoreHydration() {
  useEffect(() => {
    void useCartStore.persist.rehydrate();
    void useFavoritesStore.persist.rehydrate();
    const onStorage = (event: StorageEvent) => {
      if (event.key === CART_STORAGE_KEY) void useCartStore.persist.rehydrate();
      if (event.key === FAVORITES_STORAGE_KEY) void useFavoritesStore.persist.rehydrate();
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);
  return null;
}

export function Providers({
  locale,
  dictionary,
  market,
  children,
}: {
  locale: Locale;
  dictionary: Dictionary;
  market: MarketCode;
  children: ReactNode;
}) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 30_000,
            refetchOnWindowFocus: false,
            retry: (count, error) => count < 2 && !(isDataSourceErrorLike(error) && error.status !== undefined && error.status < 500),
          },
          mutations: { retry: false },
        },
      }),
  );

  return (
    <I18nProvider locale={locale} dictionary={dictionary}>
      <MarketProvider code={market}>
        <QueryClientProvider client={queryClient}>
          <StoreHydration />
          {children}
          <Toaster
            position="top-right"
            offset={{ top: 84, right: 16 }}
            mobileOffset={{ top: 64, left: 12, right: 12 }}
            visibleToasts={3}
            toastOptions={{
              unstyled: true,
              classNames: {
                toast:
                  "flex w-full items-start gap-3 bg-ink p-4 text-sm text-bg shadow-lg sm:w-[380px] font-sans data-[type=error]:bg-error",
                title: "font-semibold",
                description: "text-bg/80 text-[13px]",
                actionButton: "ml-auto shrink-0 font-bold underline underline-offset-4",
                cancelButton: "shrink-0 underline",
              },
            }}
          />
        </QueryClientProvider>
      </MarketProvider>
    </I18nProvider>
  );
}
