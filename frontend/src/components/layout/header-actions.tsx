"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Heart, ShoppingBag } from "lucide-react";
import { useI18n } from "@/i18n/client";
import { LOCALES, LOCALE_LABELS, switchLocaleInPath, type Locale } from "@/i18n/config";
import { useCartCount } from "@/stores/cart-store";
import { useFavoritesCount } from "@/stores/favorites-store";
import { ROUTES } from "@/config/navigation";
import { cn } from "@/lib/utils";

function CountBadge({ count, tone }: { count: number; tone: "accent" | "sand" }) {
  if (count <= 0) return null;
  return (
    <span
      aria-hidden
      className={cn(
        "absolute top-1.5 right-1 min-w-4 px-1 text-center text-[10px] leading-4 font-bold tabular",
        tone === "accent" ? "bg-accent text-bg" : "bg-sand text-ink",
      )}
    >
      {count > 99 ? "99+" : count}
    </span>
  );
}

export function FavoritesLink({ className }: { className?: string }) {
  const { t, p, href } = useI18n();
  const count = useFavoritesCount();
  return (
    <Link
      href={href(ROUTES.favorites)}
      aria-label={count > 0 ? p(count, t.a11y.favoritesWithCount) : t.nav.favorites}
      className={cn("relative flex size-11 items-center justify-center text-ink hover:text-accent", className)}
    >
      <Heart className="size-5" aria-hidden />
      <CountBadge count={count} tone="sand" />
    </Link>
  );
}

export function CartLink({ className }: { className?: string }) {
  const { t, p, href } = useI18n();
  const count = useCartCount();
  return (
    <Link
      href={href(ROUTES.cart)}
      aria-label={count > 0 ? p(count, t.a11y.cartWithCount) : t.nav.cart}
      data-testid="header-cart"
      data-count={count}
      className={cn("relative flex size-11 items-center justify-center text-ink hover:text-accent", className)}
    >
      <ShoppingBag className="size-5" aria-hidden />
      <CountBadge count={count} tone="accent" />
    </Link>
  );
}

/** Переключатель языка: сохраняет текущую страницу и её query-параметры. */
export function LanguageSwitcher({ inverse = false, className }: { inverse?: boolean; className?: string }) {
  const { locale, t } = useI18n();
  const pathname = usePathname();
  const router = useRouter();

  const go = (target: Locale) => (event: React.MouseEvent<HTMLAnchorElement>) => {
    if (target === locale) {
      event.preventDefault();
      return;
    }
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
    event.preventDefault();
    router.push(switchLocaleInPath(pathname, target) + window.location.search + window.location.hash);
  };

  return (
    <div role="group" aria-label={t.nav.language} className={cn("flex border", inverse ? "border-bg/40" : "border-line", className)}>
      {LOCALES.map((code) => {
        const active = code === locale;
        return (
          <a
            key={code}
            href={switchLocaleInPath(pathname, code)}
            hrefLang={code}
            lang={code}
            onClick={go(code)}
            aria-current={active ? "true" : undefined}
            title={LOCALE_LABELS[code].native}
            className={cn(
              "flex h-9 min-w-10 items-center justify-center px-2.5 text-[11px] font-bold tracking-[0.08em]",
              active && !inverse && "bg-ink text-bg",
              active && inverse && "bg-bg text-accent",
              !active && (inverse ? "text-bg hover:bg-bg/10" : "text-ink hover:bg-ink/[0.06]"),
            )}
          >
            {LOCALE_LABELS[code].short}
          </a>
        );
      })}
    </div>
  );
}
