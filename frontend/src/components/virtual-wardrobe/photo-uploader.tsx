"use client";

import { useId, useRef, useState, type DragEvent } from "react";
import { ImagePlus, Trash2 } from "lucide-react";
import { useI18n } from "@/i18n/client";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import type { WardrobeText } from "@/features/virtual-wardrobe/i18n";

/**
 * Загрузка фото: перетаскивание, выбор файла (на телефоне открывает галерею/камеру через системный picker),
 * клиентский предпросмотр без искажений (object-contain в пропорциях снимка), удаление.
 */
export function PhotoUploader({
  preview,
  disabled,
  busy,
  error,
  acceptedTypes,
  maxBytes,
  retentionDays,
  onFile,
  onRemove,
  text,
}: {
  preview: { url: string; width: number; height: number } | null;
  disabled: boolean;
  busy: boolean;
  error: string | null;
  acceptedTypes: readonly string[];
  maxBytes: number;
  retentionDays: number;
  onFile: (file: File) => void;
  onRemove: () => void;
  text: WardrobeText;
}) {
  const { f } = useI18n();
  const input = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const hintId = useId();
  const errorId = useId();

  const pick = (files: FileList | null) => {
    const file = files?.[0];
    if (file) onFile(file);
    if (input.current) input.current.value = "";
  };
  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    setDragging(false);
    if (!disabled) pick(event.dataTransfer.files);
  };

  return (
    <div className="flex flex-col gap-3">
      <span className="text-[13px] font-semibold">{text.upload.title}</span>
      <input
        ref={input}
        type="file"
        accept={acceptedTypes.join(",")}
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={(event) => pick(event.target.files)}
        data-testid="photo-input"
      />
      {preview ? (
        <div className="flex flex-col gap-2">
          <div
            className="relative mx-auto w-full overflow-hidden bg-neutral-100"
            style={{ aspectRatio: `${preview.width} / ${preview.height}`, maxWidth: `min(280px, calc(40vh * ${preview.width} / ${preview.height}))` }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- local blob / private file, never optimized or cached */}
            <img src={preview.url} alt={text.upload.previewAlt} className="absolute inset-0 size-full object-contain" />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" size="sm" onClick={() => input.current?.click()} disabled={disabled || busy}>
              {text.upload.change}
              <ImagePlus className="size-4" aria-hidden />
            </Button>
            <Button variant="ghost" size="sm" onClick={onRemove} disabled={busy} data-testid="photo-remove">
              {text.upload.remove}
              <Trash2 className="size-4" aria-hidden />
            </Button>
          </div>
        </div>
      ) : (
        <div
          onDragOver={(event) => {
            event.preventDefault();
            if (!disabled) setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          className={cn(
            "flex flex-col items-center gap-3 border border-dashed px-4 py-7 text-center transition-colors",
            dragging ? "border-accent bg-accent-100" : "border-divider",
            disabled && "opacity-50",
          )}
        >
          <ImagePlus className="size-7 text-grey" aria-hidden strokeWidth={1.5} />
          <span className="hidden text-sm md:block">{text.upload.drop}</span>
          <span className="hidden text-xs text-grey md:block">{text.upload.or}</span>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => input.current?.click()}
            disabled={disabled || busy}
            aria-describedby={`${hintId}${error ? ` ${errorId}` : ""}`}
            data-testid="photo-choose"
          >
            {text.upload.choose}
            <ImagePlus className="size-4" aria-hidden />
          </Button>
          <span id={hintId} className="text-xs text-grey">
            {f(text.upload.formats, { size: Math.round(maxBytes / 1024 / 1024) })}
          </span>
        </div>
      )}
      {error ? (
        <p id={errorId} role="alert" className="text-[13px] font-semibold text-error">
          {error}
        </p>
      ) : null}
      <details className="group bg-tint/60 px-4 py-3 text-[13px]">
        <summary className="cursor-pointer font-semibold">{text.upload.tipsTitle}</summary>
        <ul className="mt-2 flex list-disc flex-col gap-1 pl-5 text-grey">
          {text.upload.tips.map((tip) => (
            <li key={tip}>{tip}</li>
          ))}
        </ul>
      </details>
      <p className="text-xs leading-normal text-grey">{f(text.upload.privacy, { days: retentionDays })}</p>
    </div>
  );
}
