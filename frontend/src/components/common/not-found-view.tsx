"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { useI18n } from "@/i18n/client";
import { Button } from "@/components/ui/button";
import { ROUTES } from "@/config/navigation";

export function NotFoundView({ title, text }: { title?: string; text?: string }) {
  const { t, href } = useI18n();
  return (
    <div className="container-skos flex flex-col items-start gap-5 py-20 md:py-28">
      <span className="kicker text-accent">404</span>
      <h1 className="max-w-[720px] text-[40px] leading-none font-medium tracking-[-0.04em] md:text-[56px]">{title ?? t.errors.notFoundTitle}</h1>
      <p className="max-w-[520px] text-[15px] leading-relaxed text-grey">{text ?? t.errors.notFoundText}</p>
      <div className="flex flex-wrap gap-2">
        <Button asChild className="min-w-60">
          <Link href={href(ROUTES.catalog)}>
            {t.common.toCatalog}
            <ArrowRight className="size-[18px]" aria-hidden />
          </Link>
        </Button>
        <Button asChild variant="secondary" align="start">
          <Link href={href(ROUTES.home)}>{t.common.toHome}</Link>
        </Button>
      </div>
    </div>
  );
}
