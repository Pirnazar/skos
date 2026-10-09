"use client";

import { useRouter } from "next/navigation";
import { Heart } from "lucide-react";
import { toast } from "sonner";
import { useI18n } from "@/i18n/client";
import { useFavoritesStore, useIsFavorite } from "@/stores/favorites-store";
import { ROUTES } from "@/config/navigation";
import { cn } from "@/lib/utils";

export function FavoriteButton({
  productId,
  productName,
  className,
  variant = "plain",
}: {
  productId: string;
  productName: string;
  className?: string;
  variant?: "plain" | "boxed" | "outline";
}) {
  const { t, href } = useI18n();
  const router = useRouter();
  const isFavorite = useIsFavorite(productId);
  const toggle = useFavoritesStore((s) => s.toggle);

  return (
    <button
      type="button"
      aria-pressed={isFavorite}
      aria-label={`${isFavorite ? t.common.favRemove : t.common.favAdd}: ${productName}`}
      onClick={() => {
        const on = toggle(productId);
        toast(on ? t.favorites.added : t.favorites.removed, {
          description: productName,
          action: on ? { label: t.favorites.toFavorites, onClick: () => router.push(href(ROUTES.favorites)) } : undefined,
        });
      }}
      className={cn(
        "flex items-center justify-center transition-colors",
        variant === "plain" && "size-11",
        variant === "boxed" && "size-11 bg-bg",
        variant === "outline" && "size-14 border border-divider hover:bg-ink/[0.06]",
        isFavorite ? "text-accent" : "text-ink hover:text-accent",
        className,
      )}
    >
      <Heart className={cn("size-5", variant === "outline" && "size-[22px]")} fill={isFavorite ? "currentColor" : "none"} aria-hidden />
    </button>
  );
}
