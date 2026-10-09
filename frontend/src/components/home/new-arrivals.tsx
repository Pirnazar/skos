"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import type { ProductSummary } from "@/domain/models/product";
import { useI18n } from "@/i18n/client";
import { ROUTES } from "@/config/navigation";
import { homeContent } from "@/content/home";
import { ProductCard } from "@/components/product/product-card";
import { Kicker } from "@/components/ui/misc";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type TabKey = "all" | keyof typeof homeContent.newTabs;
const TABS: readonly TabKey[] = ["all", "tops", "bottoms", "layers"];

export function NewArrivals({ products }: { products: readonly ProductSummary[] }) {
  const { t, href } = useI18n();
  const [tab, setTab] = useState<TabKey>("all");
  const visible = (
    tab === "all" ? products : products.filter((p) => (homeContent.newTabs[tab] as readonly string[]).includes(p.category.slug))
  ).slice(0, 4);

  return (
    <section aria-labelledby="home-new" className="container-skos pb-14 md:pb-[72px] xl:pb-[104px]">
      <div className="mb-7 flex flex-wrap items-end justify-between gap-x-8 gap-y-5 border-t-2 border-divider pt-7">
        <div className="flex flex-col gap-3">
          <Kicker>{t.home.newKicker}</Kicker>
          <h2 id="home-new" className="text-[30px] leading-[1.05] font-medium tracking-[-0.03em] md:text-4xl xl:text-[44px]">
            {t.home.newTitle}
          </h2>
        </div>
        <div className="flex max-w-full items-center gap-6 overflow-x-auto scrollbar-none">
          <div role="tablist" aria-label={t.home.newTitle} className="flex gap-5">
            {TABS.map((key) => (
              <button
                key={key}
                type="button"
                role="tab"
                id={`new-tab-${key}`}
                aria-selected={tab === key}
                aria-controls="new-panel"
                onClick={() => setTab(key)}
                className={cn(
                  "h-11 flex-none border-b-2 text-sm whitespace-nowrap hover:text-ink",
                  tab === key ? "border-ink font-semibold text-ink" : "border-transparent font-medium text-grey",
                )}
              >
                {t.home.newTabs[key]}
              </button>
            ))}
          </div>
          <Link href={href(ROUTES.newArrivals)} className="hidden flex-none items-center gap-2 border-b-2 border-ink py-2 text-sm font-semibold xl:flex">
            {t.common.seeAll}
            <ArrowRight className="size-4" aria-hidden />
          </Link>
        </div>
      </div>
      <div
        id="new-panel"
        role="tabpanel"
        aria-labelledby={`new-tab-${tab}`}
        key={tab}
        className="grid animate-rise grid-cols-2 gap-x-2 gap-y-7 md:gap-x-4 md:gap-y-8 xl:grid-cols-4 xl:gap-6"
      >
        {visible.map((product) => (
          <ProductCard key={product.id} product={product} />
        ))}
      </div>
      <Button asChild variant="secondary" className="mt-7 w-full xl:hidden">
        <Link href={href(ROUTES.newArrivals)}>
          {t.common.seeAll}
          <ArrowRight className="size-[18px]" aria-hidden />
        </Link>
      </Button>
    </section>
  );
}
