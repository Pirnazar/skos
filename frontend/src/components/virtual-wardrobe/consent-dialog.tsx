"use client";

import { useState } from "react";
import Link from "next/link";
import { ShieldCheck } from "lucide-react";
import { ROUTES } from "@/config/navigation";
import { useI18n } from "@/i18n/client";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/form-controls";
import { SheetContent, SheetRoot } from "@/components/ui/sheet";
import type { WardrobeText } from "@/features/virtual-wardrobe/i18n";

/**
 * Осознанное согласие до первой передачи фото внешнему сервису. Отдельное от общих согласий,
 * версионируется (backend хранит версию текста и время), галочка по умолчанию снята.
 */
export function ConsentDialog({
  open,
  onOpenChange,
  version,
  retentionDays,
  busy,
  error,
  onAccept,
  text,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  version: string;
  retentionDays: number;
  busy: boolean;
  error: string | null;
  onAccept: () => void;
  text: WardrobeText;
}) {
  const { t, f, href } = useI18n();
  const [checked, setChecked] = useState(false);
  return (
    <SheetRoot
      open={open}
      onOpenChange={(value) => {
        if (!value) setChecked(false);
        onOpenChange(value);
      }}
    >
      <SheetContent
        side="center"
        title={text.consent.title}
        closeLabel={t.common.close}
        bodyClassName="px-4 py-5 md:px-6"
        footer={
          <div className="flex flex-col-reverse gap-2 md:flex-row md:justify-end">
            <Button variant="ghost" onClick={() => onOpenChange(false)}>
              {text.consent.cancel}
            </Button>
            <Button onClick={onAccept} disabled={!checked || busy} data-testid="consent-accept">
              {text.consent.accept}
              <ShieldCheck className="size-5" aria-hidden />
            </Button>
          </div>
        }
      >
        <div className="flex flex-col gap-4 text-sm leading-relaxed">
          <p className="font-medium">{text.consent.intro}</p>
          <ul className="flex list-disc flex-col gap-2 pl-5 text-grey">
            {text.consent.points.map((point) => (
              <li key={point}>{f(point, { days: retentionDays })}</li>
            ))}
          </ul>
          <label className="flex cursor-pointer items-start gap-3 bg-surface p-4">
            <Checkbox checked={checked} onChange={(event) => setChecked(event.target.checked)} data-testid="consent-checkbox" />
            <span>{text.consent.checkbox}</span>
          </label>
          {error ? (
            <p role="alert" className="text-[13px] font-semibold text-error">
              {error}
            </p>
          ) : null}
          <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-grey">
            <span>{f(text.consent.version, { v: version })}</span>
            <Link href={href(ROUTES.privacy)} className="underline underline-offset-4" target="_blank">
              {text.consent.privacy}
            </Link>
          </p>
        </div>
      </SheetContent>
    </SheetRoot>
  );
}
