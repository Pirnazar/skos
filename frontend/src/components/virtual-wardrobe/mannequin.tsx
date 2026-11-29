import type { Outfit, WardrobeItem } from "@/domain/models/wardrobe";

/**
 * Схематичный 2D-манекен. Не изображение покупателя и не «наложение» одежды на фото:
 * силуэты вещей залиты цветом выбранного варианта, чтобы показать состав и цвета образа.
 */
const BODY = "#D9D5CB";
const LINE = "rgb(32 37 34 / 0.35)";

function colorOf(outfitColor: string | null, item: WardrobeItem | undefined): string | null {
  if (!item) return null;
  return item.colors.find((c) => c.id === outfitColor)?.hex ?? item.colors[0]?.hex ?? "#8A8F88";
}

export function Mannequin({ outfit, items, label }: { outfit: Outfit; items: ReadonlyMap<string, WardrobeItem>; label: string }) {
  const slot = (role: keyof Outfit) => {
    const s = outfit[role];
    return s ? colorOf(s.colorId, items.get(s.productId)) : null;
  };
  const set = slot("sets");
  const top = slot("tops") ?? set;
  const bottom = slot("bottoms") ?? set;
  const outer = slot("outerwear");

  return (
    <svg viewBox="0 0 240 520" role="img" aria-label={label} className="mx-auto h-full max-h-[560px] w-auto">
      {/* Силуэт */}
      <g fill={BODY} stroke={LINE} strokeWidth="1.2">
        <ellipse cx="120" cy="48" rx="24" ry="29" />
        <rect x="111" y="74" width="18" height="18" rx="6" />
        <path d="M78 96 Q120 84 162 96 L170 230 Q120 244 70 230 Z" />
        <path d="M78 98 L54 214 L64 218 L90 128 Z" />
        <path d="M162 98 L186 214 L176 218 L150 128 Z" />
        <path d="M74 230 L82 496 L112 496 L118 262 L122 262 L128 496 L158 496 L166 230 Z" />
      </g>

      {top ? (
        <g data-testid="mannequin-top" fill={top} stroke={LINE} strokeWidth="1.4">
          <path d="M76 96 Q120 82 164 96 L172 236 Q120 248 68 236 Z" />
          <path d="M76 98 L50 196 L68 202 L92 128 Z" />
          <path d="M164 98 L190 196 L172 202 L148 128 Z" />
          <path d="M106 90 Q120 104 134 90" fill="none" strokeWidth="1.6" />
        </g>
      ) : null}

      {bottom ? (
        <g data-testid="mannequin-bottom" fill={bottom} stroke={LINE} strokeWidth="1.4">
          <path d="M70 232 Q120 244 170 232 L162 498 L128 498 L121 284 L119 284 L112 498 L78 498 Z" />
          <path d="M70 238 L170 238" fill="none" />
        </g>
      ) : null}

      {outer ? (
        <g data-testid="mannequin-outerwear" fill={outer} stroke={LINE} strokeWidth="1.4" opacity="0.96">
          <path d="M72 94 Q96 84 112 92 L114 282 L66 276 Z" />
          <path d="M168 94 Q144 84 128 92 L126 282 L174 276 Z" />
          <path d="M72 96 L44 222 L64 228 L90 130 Z" />
          <path d="M168 96 L196 222 L176 228 L150 130 Z" />
        </g>
      ) : null}
      {set && !outer ? (
        // Пиджак комплекта поверх рубашки-силуэта: лацканы показывают, что это костюм, а не отдельный верх.
        <g fill="none" stroke={LINE} strokeWidth="1.6">
          <path d="M108 92 L120 150 L132 92" />
          <path d="M120 150 L120 236" strokeDasharray="3 4" />
        </g>
      ) : null}
    </svg>
  );
}
