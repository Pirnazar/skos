"use client";

import Link from "next/link";
import { AlertCircle, CheckCircle2, Loader2, RefreshCw, Sparkles, Trash2 } from "lucide-react";
import type { Outfit, TryOnQuota, WardrobeItem, WardrobeRole, WardrobeSettings } from "@/domain/models/wardrobe";
import { outfitSlots } from "@/domain/services/outfit";
import { ROUTES } from "@/config/navigation";
import { useI18n } from "@/i18n/client";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { errorText, type WardrobeText } from "@/features/virtual-wardrobe/i18n";
import type { CustomerSession } from "@/features/virtual-wardrobe/api";
import { isBusy, type TryOnMachineState } from "@/features/virtual-wardrobe/try-on-machine";
import { PhotoUploader } from "./photo-uploader";

export interface PhotoState {
  readonly preview: { url: string; width: number; height: number } | null;
  readonly busy: boolean;
  readonly error: string | null;
}

export function TryOnPanel({
  settings,
  session,
  outfit,
  items,
  target,
  onTarget,
  photo,
  onFile,
  onRemovePhoto,
  machine,
  quota,
  onStart,
  onRetry,
  onDeleteResult,
  onWithdraw,
  consentGranted,
  text,
}: {
  settings: WardrobeSettings;
  session: CustomerSession | undefined;
  outfit: Outfit;
  items: ReadonlyMap<string, WardrobeItem>;
  target: WardrobeRole | null;
  onTarget: (role: WardrobeRole) => void;
  photo: PhotoState;
  onFile: (file: File) => void;
  onRemovePhoto: () => void;
  machine: TryOnMachineState;
  quota: TryOnQuota | null;
  onStart: () => void;
  onRetry: () => void;
  onDeleteResult: () => void;
  onWithdraw: () => void;
  consentGranted: boolean;
  text: WardrobeText;
}) {
  const { f, href, locale } = useI18n();
  const nextPath = encodeURIComponent(`/${locale}/virtual-wardrobe`);
  const heading = (
    <div className="flex flex-col gap-1">
      <h2 id="wardrobe-try-on" className="flex items-center gap-2 text-xl font-medium tracking-[-0.02em]">
        <Sparkles className="size-5" aria-hidden />
        {text.tryOn.title}
      </h2>
      <p className="text-[13px] leading-normal text-grey">{text.tryOn.subtitle}</p>
    </div>
  );

  if (!settings.tryOn.available) {
    return (
      <section aria-labelledby="wardrobe-try-on" className="flex flex-col gap-3 bg-surface p-4 md:p-5" data-testid="try-on-unavailable">
        {heading}
        <div className="flex gap-3 border-l-2 border-sand bg-tint/60 p-4 text-sm">
          <AlertCircle className="mt-0.5 size-5 shrink-0 text-sand-deep" aria-hidden />
          <div className="flex flex-col gap-1">
            <b>{text.tryOn.unavailableTitle}</b>
            <span className="text-grey">
              {(settings.tryOn.reason && text.tryOn.reason[settings.tryOn.reason]) ?? ""} {text.tryOn.unavailableText}
            </span>
          </div>
        </div>
      </section>
    );
  }

  if (!session?.authenticated) {
    return (
      <section aria-labelledby="wardrobe-try-on" className="flex flex-col gap-4 bg-surface p-4 md:p-5" data-testid="try-on-sign-in">
        {heading}
        <div className="flex flex-col gap-2 text-sm">
          <b>{text.tryOn.signInTitle}</b>
          <span className="text-grey">{session && !session.available ? text.tryOn.accountUnavailable : text.tryOn.signInText}</span>
        </div>
        {session?.available !== false ? (
          <div className="flex flex-wrap gap-2">
            <Button asChild size="sm">
              <Link href={`${href(`${ROUTES.account}/login`)}?next=${nextPath}`}>{text.tryOn.signIn}</Link>
            </Button>
            <Button asChild size="sm" variant="secondary">
              <Link href={`${href(`${ROUTES.account}/register`)}?next=${nextPath}`}>{text.tryOn.register}</Link>
            </Button>
          </div>
        ) : null}
      </section>
    );
  }

  const slots = outfitSlots(outfit).filter((s) => items.has(s.productId));
  const selected = target ? outfit[target] : undefined;
  const selectedItem = selected ? items.get(selected.productId) : undefined;
  const busy = isBusy(machine.phase) || photo.busy;
  const canStart =
    !!photo.preview && !!selected?.variantId && !!selectedItem?.tryOnAvailable && !busy && (quota === null || quota.remaining > 0);
  const statusText =
    machine.phase === "idle"
      ? null
      : machine.phase === "failed"
        ? errorText(text, machine.errorCode)
        : text.tryOn.status[machine.phase];

  return (
    <section aria-labelledby="wardrobe-try-on" className="flex flex-col gap-5 bg-surface p-4 md:p-5" data-testid="try-on-panel">
      {heading}
      {settings.tryOn.isDemo ? <p className="bg-sand/30 px-3 py-2 text-xs font-semibold">{text.tryOn.demoNotice}</p> : null}

      <PhotoUploader
        preview={photo.preview}
        disabled={busy}
        busy={photo.busy}
        error={photo.error}
        acceptedTypes={settings.acceptedTypes}
        maxBytes={settings.maxUploadBytes}
        retentionDays={settings.retentionDays}
        onFile={onFile}
        onRemove={onRemovePhoto}
        text={text}
      />

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-[13px] font-semibold">{text.tryOn.garment}</legend>
        {slots.length === 0 ? <p className="text-xs text-grey">{text.tryOn.garmentHint}</p> : null}
        {slots.map((slot) => {
          const item = items.get(slot.productId)!;
          const allowed = item.tryOnAvailable && settings.allowedCategories.includes(slot.role);
          return (
            <label
              key={slot.role}
              className={cn("flex items-start gap-3 border p-3 text-[13px]", target === slot.role ? "border-ink" : "border-line", !allowed && "opacity-60")}
            >
              <input
                type="radio"
                name="try-on-target"
                className="mt-0.5 size-4 accent-[var(--color-accent)]"
                checked={target === slot.role}
                disabled={!allowed || busy}
                onChange={() => onTarget(slot.role)}
              />
              <span className="flex flex-col gap-0.5">
                <span className="font-medium">{item.name}</span>
                <span className="text-xs text-grey">
                  {text.rolesSingle[slot.role]}
                  {!allowed ? ` · ${text.tryOn.garmentBlocked}` : !slot.variantId ? ` · ${text.outfit.chooseSize}` : ""}
                </span>
              </span>
            </label>
          );
        })}
      </fieldset>

      <div className="flex flex-col gap-2">
        {machine.phase === "failed" && machine.retryable ? (
          <Button onClick={onRetry} data-testid="try-on-retry">
            {text.tryOn.retry}
            <RefreshCw className="size-5" aria-hidden />
          </Button>
        ) : (
          <Button onClick={onStart} disabled={!canStart} aria-describedby="try-on-status" data-testid="try-on-start">
            {machine.phase === "completed" ? text.tryOn.again : text.tryOn.start}
            {busy ? <Loader2 className="size-5 animate-spin" aria-hidden /> : <Sparkles className="size-5" aria-hidden />}
          </Button>
        )}
        <p
          id="try-on-status"
          role="status"
          aria-live="polite"
          data-testid="try-on-status"
          data-phase={machine.phase}
          className={cn("flex min-h-5 items-start gap-2 text-[13px]", machine.phase === "failed" ? "font-semibold text-error" : "text-grey")}
        >
          {machine.phase === "completed" ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden /> : null}
          {statusText}
        </p>
        {quota ? (
          <p className="text-xs text-grey" data-testid="try-on-quota">
            {f(text.tryOn.quota, { n: quota.remaining, limit: quota.limit })}
          </p>
        ) : null}
        {machine.phase === "completed" && machine.job ? (
          <Button variant="ghost" size="sm" onClick={onDeleteResult} data-testid="try-on-delete">
            {text.tryOn.deleteResult}
            <Trash2 className="size-4" aria-hidden />
          </Button>
        ) : null}
      </div>
      <p className="border-t border-line pt-3 text-xs leading-normal text-grey">{text.disclaimer}</p>
      {consentGranted ? (
        <button type="button" onClick={onWithdraw} className="self-start text-xs text-grey underline underline-offset-4 hover:text-ink">
          {text.consent.withdraw}
        </button>
      ) : null}
    </section>
  );
}
