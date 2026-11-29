"use client";

import { useState } from "react";

/**
 * Сравнение «до / после» без искажения: оба снимка в одном блоке с пропорциями исходного фото
 * и object-contain. Ползунок — нативный range (клавиатура, экранные дикторы).
 * Приватные файлы показываются обычным <img>, чтобы не попадать в кэш оптимизатора изображений Next.js.
 */
export function BeforeAfter({
  beforeUrl,
  afterUrl,
  width,
  height,
  labels,
}: {
  beforeUrl: string;
  afterUrl: string;
  width: number;
  height: number;
  labels: { before: string; after: string; compare: string; hint: string };
}) {
  const [position, setPosition] = useState(50);
  return (
    <figure className="flex flex-col gap-2">
      {/* Высота ограничена 70vh через ширину: пропорции снимка сохраняются на любом экране. */}
      <div
        className="relative mx-auto w-full overflow-hidden bg-neutral-100"
        style={{ aspectRatio: `${width} / ${height}`, maxWidth: `calc(70vh * ${width} / ${height})` }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- private signed file, must not be cached by next/image */}
        <img src={afterUrl} alt={labels.after} className="absolute inset-0 size-full object-contain" draggable={false} />
        <div className="absolute inset-0" style={{ clipPath: `inset(0 ${100 - position}% 0 0)` }}>
          {/* eslint-disable-next-line @next/next/no-img-element -- private signed file */}
          <img src={beforeUrl} alt={labels.before} className="absolute inset-0 size-full object-contain" draggable={false} />
        </div>
        <div aria-hidden className="pointer-events-none absolute inset-y-0 w-0.5 bg-bg shadow" style={{ left: `${position}%` }} />
        <span className="absolute top-2 left-2 bg-ink/80 px-2 py-1 text-[11px] font-semibold text-bg">{labels.before}</span>
        <span className="absolute top-2 right-2 bg-ink/80 px-2 py-1 text-[11px] font-semibold text-bg">{labels.after}</span>
      </div>
      <input
        type="range"
        min={0}
        max={100}
        value={position}
        onChange={(event) => setPosition(Number(event.target.value))}
        aria-label={labels.compare}
        aria-valuetext={`${labels.before} ${position}% / ${labels.after} ${100 - position}%`}
        className="w-full accent-[var(--color-accent)]"
      />
      <figcaption className="text-xs text-grey">{labels.hint}</figcaption>
    </figure>
  );
}
