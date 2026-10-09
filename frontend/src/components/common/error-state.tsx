"use client";

import Link from "next/link";
import { AlertTriangle, RefreshCw } from "lucide-react";
import { useI18n } from "@/i18n/client";
import { Button } from "@/components/ui/button";

/** Состояние ошибки для error.tsx: понятный текст + повтор без перезагрузки страницы. */
export function ErrorState({ title, text, onRetry }: { title?: string; text?: string; onRetry?: () => void }) {
  const { t, href } = useI18n();
  return (
    <div role="alert" className="container-skos flex max-w-[640px] flex-col items-start gap-5 py-20">
      <AlertTriangle className="size-9" strokeWidth={1.25} aria-hidden />
      <h1 className="text-[32px] leading-tight font-medium tracking-tight">{title ?? t.errors.genericTitle}</h1>
      <p className="text-[15px] leading-relaxed text-grey">{text ?? t.errors.genericText}</p>
      <div className="flex flex-wrap gap-2">
        {onRetry ? (
          <Button onClick={onRetry} className="min-w-[200px]">
            {t.common.retry}
            <RefreshCw className="size-4" aria-hidden />
          </Button>
        ) : null}
        <Button asChild variant="secondary" align="start">
          <Link href={href("/")}>{t.common.toHome}</Link>
        </Button>
      </div>
    </div>
  );
}
