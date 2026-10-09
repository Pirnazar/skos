"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight } from "lucide-react";
import type { ProductSummary } from "@/domain/models/product";
import { useI18n } from "@/i18n/client";
import { ProductCard } from "@/components/product/product-card";
import { Button } from "@/components/ui/button";
import { Kicker } from "@/components/ui/misc";

/** Лента «Популярные модели»: стрелки на desktop, свайп со scroll-snap на mobile. */
export function ProductCarousel({ products, kicker, title, id }: { products: readonly ProductSummary[]; kicker: string; title: string; id: string }) {
  const { t } = useI18n();
  const track = useRef<HTMLDivElement>(null);
  const [state, setState] = useState({ atStart: true, atEnd: false, first: 1, last: 4 });

  const update = useCallback(() => {
    const el = track.current;
    if (!el) return;
    const item = el.querySelector<HTMLElement>("[data-slide]");
    const step = item ? item.offsetWidth + 24 : el.clientWidth;
    const first = Math.round(el.scrollLeft / step) + 1;
    const perView = Math.max(1, Math.round(el.clientWidth / step));
    setState({
      atStart: el.scrollLeft <= 2,
      atEnd: el.scrollLeft + el.clientWidth >= el.scrollWidth - 2,
      first,
      last: Math.min(products.length, first + perView - 1),
    });
  }, [products.length]);

  useEffect(() => {
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, [update]);

  const scrollBy = (dir: 1 | -1) => {
    const el = track.current;
    const item = el?.querySelector<HTMLElement>("[data-slide]");
    if (!el || !item) return;
    el.scrollBy({ left: dir * (item.offsetWidth + 24), behavior: "smooth" });
  };

  const pad = (n: number) => String(n).padStart(2, "0");

  return (
    <section aria-labelledby={id} className="pb-12 md:pb-20">
      <div className="container-skos">
        <div className="mb-7 flex items-end justify-between gap-4 border-t-2 border-divider pt-7">
          <div className="flex flex-col gap-3">
            <Kicker>{kicker}</Kicker>
            <h2 id={id} className="text-[30px] leading-[1.05] font-medium tracking-[-0.03em] md:text-4xl xl:text-[44px]">
              {title}
            </h2>
          </div>
          <div className="hidden items-center gap-4 xl:flex">
            <span className="text-[13px] font-semibold text-grey tabular" aria-live="polite">
              {pad(state.first)}–{pad(state.last)} / {pad(products.length)}
            </span>
            <div className="flex">
              <Button variant="secondary" size="iconLg" className="size-12" onClick={() => scrollBy(-1)} disabled={state.atStart} aria-label={t.home.carouselPrev}>
                <ArrowLeft className="size-[18px]" aria-hidden />
              </Button>
              <Button variant="secondary" size="iconLg" className="-ml-px size-12" onClick={() => scrollBy(1)} disabled={state.atEnd} aria-label={t.home.carouselNext}>
                <ArrowRight className="size-[18px]" aria-hidden />
              </Button>
            </div>
          </div>
        </div>
      </div>
      <div
        ref={track}
        onScroll={update}
        className="container-skos flex snap-x snap-mandatory scroll-px-4 gap-2 overflow-x-auto scrollbar-none md:scroll-px-8 md:gap-4 xl:scroll-px-12 xl:gap-6"
      >
        {products.map((product) => (
          <div key={product.id} data-slide className="w-[64%] flex-none snap-start sm:w-[42%] md:w-[30%] xl:w-[calc((100%-72px)/4)]">
            <ProductCard product={product} />
          </div>
        ))}
      </div>
    </section>
  );
}
