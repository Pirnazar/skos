"use client";

import Image from "next/image";
import type { Outfit, TryOnJob, WardrobeItem } from "@/domain/models/wardrobe";
import { imageForColor, outfitSlots } from "@/domain/services/outfit";
import { cn } from "@/lib/utils";
import type { WardrobeText } from "@/features/virtual-wardrobe/i18n";
import { BeforeAfter } from "./before-after";
import { Mannequin } from "./mannequin";

export type PreviewMode = "schematic" | "result";

/**
 * Центральная зона: схема на манекене (всегда явно помечена «не AI») или результат AI-примерки.
 * Одежда не «накладывается» на фото покупателя без готового результата AI.
 */
export function PreviewPanel({
  outfit,
  items,
  mode,
  onMode,
  result,
  before,
  text,
}: {
  outfit: Outfit;
  items: ReadonlyMap<string, WardrobeItem>;
  mode: PreviewMode;
  onMode: (mode: PreviewMode) => void;
  result: TryOnJob | null;
  before: { url: string; width: number; height: number } | null;
  text: WardrobeText;
}) {
  const slots = outfitSlots(outfit).filter((s) => items.has(s.productId));
  const hasResult = !!result?.resultUrl && !!before;
  const showResult = hasResult && mode === "result";
  return (
    <section aria-labelledby="wardrobe-preview" className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <h2 id="wardrobe-preview" className="text-xl font-medium tracking-[-0.02em]">
          {text.preview.title}
        </h2>
        {hasResult ? (
          <div role="group" aria-label={text.preview.title} className="flex border border-line">
            {(["schematic", "result"] as const).map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={mode === value}
                onClick={() => onMode(value)}
                className={cn("h-9 px-3 text-xs font-semibold", mode === value ? "bg-ink text-bg" : "hover:bg-ink/[0.06]")}
              >
                {value === "schematic" ? text.preview.schematic : text.preview.result}
              </button>
            ))}
          </div>
        ) : null}
      </div>

      {showResult ? (
        <div className="flex flex-col gap-2" data-testid="try-on-result">
          <span className={cn("self-start px-2 py-1 text-[11px] font-bold tracking-wide uppercase", result!.isDemo ? "bg-sand text-ink" : "bg-ink text-bg")}>
            {result!.isDemo ? text.preview.demoResult : text.preview.aiBadge}
          </span>
          <BeforeAfter
            beforeUrl={before!.url}
            afterUrl={result!.resultUrl!}
            width={before!.width}
            height={before!.height}
            labels={{ before: text.preview.before, after: text.preview.after, compare: text.preview.compare, hint: text.preview.compareHint }}
          />
          <p className="text-xs leading-normal text-grey">{text.disclaimer}</p>
        </div>
      ) : (
        <div className="relative flex flex-col gap-3 bg-tint/50 p-4" data-testid="schematic-preview">
          <span className="self-start bg-bg px-2 py-1 text-[11px] font-bold tracking-wide text-grey uppercase">{text.preview.schematicBadge}</span>
          <div className="grid grid-cols-[1fr_auto] items-center gap-3">
            <div className="h-[260px] md:h-[440px]">
              <Mannequin outfit={outfit} items={items} label={text.preview.schematicNote} />
            </div>
            <ul className="flex flex-col gap-2" aria-label={text.outfit.title}>
              {slots.map((slot) => {
                const item = items.get(slot.productId)!;
                const image = imageForColor(item, slot.colorId);
                return (
                  <li key={slot.role} className="relative h-24 w-[72px] overflow-hidden md:h-28 md:w-20" style={{ backgroundColor: item.tone }}>
                    {image ? <Image src={image.thumbUrl} alt={item.name} fill sizes="80px" className="object-cover" /> : null}
                    <span className="absolute inset-x-0 bottom-0 bg-bg/90 px-1 py-0.5 text-[10px] font-semibold">{text.rolesSingle[slot.role]}</span>
                  </li>
                );
              })}
            </ul>
          </div>
          <p className="text-xs leading-normal text-grey">{slots.length === 0 ? text.preview.empty : text.preview.schematicNote}</p>
        </div>
      )}
    </section>
  );
}
