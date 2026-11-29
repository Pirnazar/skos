"use client";

import { RotateCcw, Trash2 } from "lucide-react";
import type { SavedLook } from "@/domain/models/wardrobe";
import { useI18n } from "@/i18n/client";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/misc";
import type { WardrobeText } from "@/features/virtual-wardrobe/i18n";

export function LooksPanel({
  looks,
  loading,
  error,
  onRestore,
  onDelete,
  text,
}: {
  looks: readonly SavedLook[];
  loading: boolean;
  error: boolean;
  onRestore: (look: SavedLook) => void;
  onDelete: (look: SavedLook) => void;
  text: WardrobeText;
}) {
  const { p, locale } = useI18n();
  const date = new Intl.DateTimeFormat(locale === "ru" ? "ru-RU" : "tk-TM", { day: "numeric", month: "short" });
  return (
    <section aria-labelledby="wardrobe-looks" className="flex flex-col gap-3">
      <h2 id="wardrobe-looks" className="text-xl font-medium tracking-[-0.02em]">
        {text.looks.title}
      </h2>
      {loading ? (
        <Skeleton className="h-20" />
      ) : looks.length === 0 ? (
        <p className="text-sm text-grey">{error ? text.looks.loadError : text.looks.empty}</p>
      ) : (
        <ul className="flex flex-col" data-testid="looks-list">
          {looks.map((look) => (
            <li key={look.id} className="flex items-center gap-3 border-t border-line py-3">
              {look.previewUrl ? (
                // eslint-disable-next-line @next/next/no-img-element -- private signed preview, not optimized/cached
                <img src={look.previewUrl} alt="" className="h-16 w-12 shrink-0 bg-neutral-100 object-contain" />
              ) : null}
              <div className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-sm font-medium">{look.name}</span>
                <span className="text-xs text-grey">
                  {p(look.items.length, text.looks.items)} · {look.source === "local" ? text.looks.local : text.looks.account} ·{" "}
                  {date.format(new Date(look.createdAt))}
                </span>
              </div>
              <Button variant="secondary" size="sm" onClick={() => onRestore(look)} aria-label={`${text.looks.restore}: ${look.name}`}>
                {text.looks.restore}
                <RotateCcw className="size-4" aria-hidden />
              </Button>
              <Button variant="ghost" size="icon" onClick={() => onDelete(look)} aria-label={`${text.looks.delete}: ${look.name}`}>
                <Trash2 className="size-4" aria-hidden />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
