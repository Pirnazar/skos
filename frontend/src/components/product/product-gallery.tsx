"use client";

import { useRef, useState } from "react";
import Image from "next/image";
import { ArrowLeft, ArrowRight, ZoomIn } from "lucide-react";
import type { ProductImage } from "@/domain/models/product";
import { useI18n } from "@/i18n/client";
import { cn } from "@/lib/utils";
import { SheetContent, SheetRoot } from "@/components/ui/sheet";
import { ProductImage as ProductImageBox } from "./product-image";

/** Галерея товара: миниатюры + стрелки + зум на desktop, свайп со scroll-snap на mobile. */
export function ProductGallery({ images, tone, name }: { images: readonly ProductImage[]; tone: string; name: string }) {
  const { t, f } = useI18n();
  const [index, setIndex] = useState(0);
  const [zoom, setZoom] = useState(false);
  const track = useRef<HTMLDivElement>(null);
  const count = images.length;
  const current = images[Math.min(index, count - 1)];
  const go = (delta: number) => setIndex((i) => (i + delta + count) % count);
  const pad = (n: number) => String(n).padStart(2, "0");

  if (count === 0) {
    return <ProductImageBox image={null} tone={tone} sizes="100vw" noPhotoLabel={t.common.noPhoto} className="aspect-[4/5] w-full" />;
  }

  return (
    <div aria-roledescription="carousel" aria-label={t.product.gallery}>
      {/* Desktop */}
      <div className="hidden grid-cols-[80px_minmax(0,1fr)] gap-4 xl:grid">
        <div className="flex flex-col gap-2">
          {images.map((image, i) => (
            <button
              key={image.url + i}
              type="button"
              onClick={() => setIndex(i)}
              aria-label={f(t.product.photoOf, { i: i + 1, n: count })}
              aria-current={i === index ? "true" : undefined}
              className={cn("relative h-[107px] w-20 outline-offset-2", i === index ? "outline-2 outline-ink" : "opacity-80 hover:opacity-100")}
              style={{ backgroundColor: tone }}
            >
              <Image src={image.url} alt="" fill sizes="80px" className="object-cover" />
            </button>
          ))}
        </div>
        <div className="relative aspect-[4/5] overflow-hidden" style={{ backgroundColor: tone }}>
          {current ? (
            <Image key={current.url} src={current.url} alt={current.alt || name} fill loading="eager" fetchPriority="high" sizes="(min-width: 1280px) 50vw, 100vw" className="animate-fade object-cover" />
          ) : null}
          <div className="pointer-events-none absolute bottom-4 left-4 flex gap-2 text-xs">
            <span className="bg-bg px-2 py-1.5 font-bold tabular">
              {pad(index + 1)} / {pad(count)}
            </span>
          </div>
          <div className="absolute right-4 bottom-4 flex gap-1">
            {count > 1 ? (
              <>
                <button type="button" onClick={() => go(-1)} aria-label={t.product.prevPhoto} className="flex size-11 items-center justify-center bg-bg hover:bg-ink hover:text-bg">
                  <ArrowLeft className="size-[18px]" aria-hidden />
                </button>
                <button type="button" onClick={() => go(1)} aria-label={t.product.nextPhoto} className="flex size-11 items-center justify-center bg-bg hover:bg-ink hover:text-bg">
                  <ArrowRight className="size-[18px]" aria-hidden />
                </button>
              </>
            ) : null}
            <button type="button" onClick={() => setZoom(true)} aria-label={t.product.zoom} className="flex size-11 items-center justify-center bg-bg hover:bg-ink hover:text-bg">
              <ZoomIn className="size-[18px]" aria-hidden />
            </button>
          </div>
        </div>
      </div>

      {/* Mobile / tablet */}
      <div className="relative xl:hidden">
        <div
          ref={track}
          onScroll={(event) => {
            const el = event.currentTarget;
            const width = el.firstElementChild instanceof HTMLElement ? el.firstElementChild.offsetWidth : el.clientWidth;
            const i = Math.round(el.scrollLeft / Math.max(1, width));
            if (i !== index) setIndex(i);
          }}
          className="flex snap-x snap-mandatory gap-0 overflow-x-auto scrollbar-none md:gap-2"
        >
          {images.map((image, i) => (
            <div key={image.url + i} className="relative aspect-[4/5] w-full flex-none snap-start md:w-[62%]" style={{ backgroundColor: tone }}>
              <Image
                src={image.url}
                alt={image.alt || f(t.a11y.productImage, { name, i: i + 1 })}
                fill
                loading={i === 0 ? "eager" : "lazy"}
                fetchPriority={i === 0 ? "high" : "auto"}
                sizes="(min-width: 768px) 62vw, 100vw"
                className="object-cover"
              />
            </div>
          ))}
        </div>
        {count > 1 ? (
          <div className="pointer-events-none absolute inset-x-4 bottom-3.5 flex gap-1" aria-hidden>
            {images.map((image, i) => (
              <span key={image.url + i} className={cn("h-0.5 flex-1 transition-colors", i === index ? "bg-ink" : "bg-ink/20")} />
            ))}
          </div>
        ) : null}
        <span className="sr-only" aria-live="polite">
          {f(t.product.photoOf, { i: index + 1, n: count })}
        </span>
      </div>

      <SheetRoot open={zoom} onOpenChange={setZoom}>
        <SheetContent side="full" title={`${name} · ${pad(index + 1)} / ${pad(count)}`} closeLabel={t.common.close} bodyClassName="relative flex items-stretch">
          <div className="relative m-4 flex-1" style={{ backgroundColor: tone }}>
            {current ? <Image src={current.url} alt={current.alt || name} fill sizes="100vw" className="object-contain" /> : null}
          </div>
          {count > 1 ? (
            <div className="absolute inset-x-6 bottom-8 flex justify-between">
              <button type="button" onClick={() => go(-1)} aria-label={t.product.prevPhoto} className="flex size-14 items-center justify-center border border-divider bg-bg">
                <ArrowLeft className="size-[22px]" aria-hidden />
              </button>
              <button type="button" onClick={() => go(1)} aria-label={t.product.nextPhoto} className="flex size-14 items-center justify-center border border-divider bg-bg">
                <ArrowRight className="size-[22px]" aria-hidden />
              </button>
            </div>
          ) : null}
        </SheetContent>
      </SheetRoot>
    </div>
  );
}
