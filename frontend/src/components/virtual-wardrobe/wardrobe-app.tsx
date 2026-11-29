"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import type {
  Outfit,
  OutfitSlot,
  SavedLook,
  TryOnJob,
  UploadedPhoto,
  WardrobeItem,
  WardrobeRole,
  WardrobeSettings,
} from "@/domain/models/wardrobe";
import {
  autoVariant,
  checkOutfitForCart,
  defaultColor,
  lookItemsFromOutfit,
  outfitFromLook,
  outfitSlots,
  placeInOutfit,
  removeFromOutfit,
} from "@/domain/services/outfit";
import { ROUTES } from "@/config/navigation";
import { useI18n } from "@/i18n/client";
import { useCartStore } from "@/stores/cart-store";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/form-controls";
import { Kicker } from "@/components/ui/misc";
import { SheetContent, SheetRoot } from "@/components/ui/sheet";
import { WardrobeApiError, fetchSession, wardrobeApi } from "@/features/virtual-wardrobe/api";
import { errorText, wardrobeText } from "@/features/virtual-wardrobe/i18n";
import { PhotoError, preparePhoto, validatePhotoFile } from "@/features/virtual-wardrobe/image";
import { toSavedLook, useLocalLooks } from "@/features/virtual-wardrobe/looks-store";
import { useTryOn } from "@/features/virtual-wardrobe/use-try-on";
import { CatalogPanel, type RoleFilter } from "./catalog-panel";
import { ConsentDialog } from "./consent-dialog";
import { LooksPanel } from "./looks-panel";
import { OutfitPanel } from "./outfit-panel";
import { PreviewPanel, type PreviewMode } from "./preview-panel";
import { TryOnPanel, type PhotoState } from "./try-on-panel";

export interface WardrobePreselect {
  readonly item: WardrobeItem;
  readonly colorId: string | null;
  readonly variantId: string | null;
}

interface LocalPhoto {
  readonly asset: UploadedPhoto | null;
  readonly preview: { url: string; width: number; height: number } | null;
  readonly busy: boolean;
  readonly error: string | null;
}

function codeOf(error: unknown): string {
  if (error instanceof PhotoError) return error.code;
  if (error instanceof WardrobeApiError) return error.code;
  return "generic";
}

function slotFor(item: WardrobeItem, colorId?: string | null, variantId?: string | null): OutfitSlot {
  const color = defaultColor(item, colorId);
  const variant = variantId && item.variants.some((v) => v.id === variantId && v.colorId === color) ? variantId : autoVariant(item, color);
  return { role: item.role, productId: item.productId, colorId: color, variantId: variant };
}

export function WardrobeApp({ initialSettings, preselect }: { initialSettings: WardrobeSettings; preselect: WardrobePreselect | null }) {
  const { locale, p, href, t } = useI18n();
  const text = wardrobeText(locale);
  const router = useRouter();
  const queryClient = useQueryClient();
  const addToCart = useCartStore((s) => s.add);

  const [items, setItems] = useState<ReadonlyMap<string, WardrobeItem>>(
    () => new Map(preselect ? [[preselect.item.productId, preselect.item]] : []),
  );
  const [outfit, setOutfit] = useState<Outfit>(() =>
    preselect ? placeInOutfit({}, slotFor(preselect.item, preselect.colorId, preselect.variantId)) : {},
  );
  const [filter, setFilter] = useState<RoleFilter>(preselect?.item.role ?? "all");
  const [target, setTarget] = useState<WardrobeRole | null>(preselect?.item.tryOnAvailable ? preselect.item.role : null);
  const [previewMode, setPreviewMode] = useState<PreviewMode>("schematic");
  const [photo, setPhoto] = useState<LocalPhoto>({ asset: null, preview: null, busy: false, error: null });
  const [consentOpen, setConsentOpen] = useState(false);
  const [consentBusy, setConsentBusy] = useState(false);
  const [consentError, setConsentError] = useState<string | null>(null);
  const [saveOpen, setSaveOpen] = useState(false);
  const [lookName, setLookName] = useState("");
  const [saving, setSaving] = useState(false);
  const pendingFile = useRef<File | null>(null);

  const register = useCallback((incoming: readonly WardrobeItem[]) => {
    setItems((current) => {
      let changed = false;
      const next = new Map(current);
      for (const item of incoming) {
        if (next.get(item.productId) !== item) {
          next.set(item.productId, item);
          changed = true;
        }
      }
      return changed ? next : current;
    });
  }, []);

  // ── Session, consent, quota, looks ──
  // Server-rendered rules are shown at once and refreshed in the background (availability can change).
  const settings = useQuery({
    queryKey: ["wardrobe", "settings", locale],
    queryFn: () => wardrobeApi.settings(locale),
    initialData: initialSettings,
    initialDataUpdatedAt: 0,
  }).data;
  const session = useQuery({ queryKey: ["wardrobe", "session"], queryFn: fetchSession, staleTime: 60_000 });
  const authenticated = session.data?.authenticated === true;
  const aiReady = authenticated && settings.tryOn.available;
  const consent = useQuery({ queryKey: ["wardrobe", "consent"], queryFn: wardrobeApi.consent, enabled: aiReady });
  const history = useQuery({ queryKey: ["wardrobe", "try-ons"], queryFn: wardrobeApi.tryOns, enabled: aiReady });
  const serverLooks = useQuery({ queryKey: ["wardrobe", "looks"], queryFn: wardrobeApi.looks, enabled: authenticated });
  const localLooks = useLocalLooks((s) => s.looks);
  const localHydrated = useLocalLooks((s) => s.hydrated);
  const consentGranted = consent.data?.granted === true;

  useEffect(() => {
    void useLocalLooks.persist.rehydrate();
  }, []);

  // Guest looks move to the account after sign-in (idempotent by clientRef), then leave this browser.
  const syncing = useRef(false);
  useEffect(() => {
    if (!authenticated || !localHydrated || localLooks.length === 0 || syncing.current) return;
    syncing.current = true;
    const batch = localLooks.map((l) => ({ clientRef: l.id, name: l.name, items: l.items }));
    wardrobeApi
      .importLooks(batch)
      .then((imported) => {
        useLocalLooks.getState().removeMany(batch.map((l) => l.clientRef));
        void queryClient.invalidateQueries({ queryKey: ["wardrobe", "looks"] });
        if (imported.length > 0) toast(p(imported.length, text.looks.synced));
      })
      .catch(() => undefined)
      .finally(() => {
        syncing.current = false;
      });
  }, [authenticated, localHydrated, localLooks, p, queryClient, text.looks.synced]);

  const looks: SavedLook[] = useMemo(
    () => [...(serverLooks.data ?? []), ...localLooks.map(toSavedLook)],
    [serverLooks.data, localLooks],
  );

  // ── Try-on ──
  const onFinished = useCallback(
    (job: TryOnJob) => {
      void queryClient.invalidateQueries({ queryKey: ["wardrobe", "try-ons"] });
      if (job.status === "completed") setPreviewMode("result");
    },
    [queryClient],
  );
  const tryOn = useTryOn(onFinished);

  useEffect(
    () => () => {
      if (photo.preview?.url.startsWith("blob:")) URL.revokeObjectURL(photo.preview.url);
    },
    [photo.preview],
  );

  const upload = useCallback(
    async (file: File) => {
      setPhoto((current) => ({ ...current, busy: true, error: null }));
      tryOn.reset();
      setPreviewMode("schematic");
      try {
        await validatePhotoFile(file, { acceptedTypes: settings.acceptedTypes, maxBytes: settings.maxUploadBytes });
        const prepared = await preparePhoto(file);
        if (prepared.blob.size > settings.maxUploadBytes) throw new PhotoError("file_too_large");
        const previous = photo.asset;
        const asset = await wardrobeApi.uploadPhoto(prepared.blob, "photo.jpg");
        if (previous) void wardrobeApi.deletePhoto(previous.id).catch(() => undefined);
        setPhoto({
          asset,
          preview: { url: URL.createObjectURL(prepared.blob), width: prepared.width, height: prepared.height },
          busy: false,
          error: null,
        });
      } catch (error) {
        const code = codeOf(error);
        if (code === "unauthorized") void session.refetch();
        setPhoto((current) => ({ ...current, busy: false, error: errorText(text, code) }));
      }
    },
    [photo.asset, session, settings.acceptedTypes, settings.maxUploadBytes, text, tryOn],
  );

  const onFile = (file: File) => {
    // Consent comes first: the photo is not stored or transferred anywhere before it.
    if (!consentGranted) {
      pendingFile.current = file;
      setConsentError(null);
      setConsentOpen(true);
      return;
    }
    void upload(file);
  };

  const acceptConsent = async () => {
    setConsentBusy(true);
    setConsentError(null);
    try {
      const state = await wardrobeApi.grantConsent(consent.data?.currentVersion ?? settings.consentVersion);
      queryClient.setQueryData(["wardrobe", "consent"], state);
      setConsentOpen(false);
      const file = pendingFile.current;
      pendingFile.current = null;
      if (file) void upload(file);
    } catch (error) {
      setConsentError(errorText(text, codeOf(error)));
      if (codeOf(error) === "consent_version_mismatch") void consent.refetch();
    } finally {
      setConsentBusy(false);
    }
  };

  const removePhoto = async () => {
    tryOn.reset();
    setPreviewMode("schematic");
    const asset = photo.asset;
    setPhoto({ asset: null, preview: null, busy: false, error: null });
    if (asset) {
      try {
        await wardrobeApi.deletePhoto(asset.id);
        toast(text.upload.removed);
      } catch (error) {
        toast.error(errorText(text, codeOf(error)));
      }
    }
  };

  const startTryOn = () => {
    const slot = target ? outfit[target] : undefined;
    if (!photo.asset || !slot?.variantId) return;
    if (!consentGranted) {
      setConsentOpen(true);
      return;
    }
    setPreviewMode("schematic");
    tryOn.start(photo.asset.id, slot.variantId);
  };

  const deleteResult = async () => {
    const job = tryOn.state.job;
    if (!job) return;
    try {
      await wardrobeApi.deleteTryOn(job.id);
      tryOn.reset();
      setPreviewMode("schematic");
      toast(text.tryOn.resultDeleted);
    } catch (error) {
      toast.error(errorText(text, codeOf(error)));
    }
  };

  const withdrawConsent = async () => {
    try {
      await wardrobeApi.revokeConsent();
      tryOn.reset();
      setPreviewMode("schematic");
      setPhoto({ asset: null, preview: null, busy: false, error: null });
      void queryClient.invalidateQueries({ queryKey: ["wardrobe"] });
      toast(text.consent.withdrawn);
    } catch (error) {
      toast.error(errorText(text, codeOf(error)));
    }
  };

  // ── Outfit ──
  const addItem = useCallback(
    (item: WardrobeItem) => {
      register([item]);
      setOutfit((current) => placeInOutfit(current, slotFor(item, current[item.role]?.productId === item.productId ? current[item.role]?.colorId : null)));
      if (item.tryOnAvailable && settings.allowedCategories.includes(item.role)) setTarget(item.role);
    },
    [register, settings.allowedCategories],
  );

  const rolesLabel = (roles: readonly WardrobeRole[]) => roles.map((r) => text.rolesSingle[r]).join(", ");

  const focusSize = (role: WardrobeRole) => document.querySelector<HTMLSelectElement>(`[data-testid="size-select-${role}"]`)?.focus();

  const addOutfitToCart = () => {
    const check = checkOutfitForCart(outfit, items);
    if (check.missingSize.length > 0) {
      toast.error(text.outfit.missingSize.replace("{roles}", rolesLabel(check.missingSize)));
      focusSize(check.missingSize[0]!);
      return;
    }
    if (check.unavailable.length > 0) {
      toast.error(text.outfit.unavailable.replace("{roles}", rolesLabel(check.unavailable)));
      return;
    }
    let added = 0;
    for (const { item, variant } of check.lines) {
      const result = addToCart({ productId: item.productId, variantId: variant.id, quantity: 1, available: variant.inventory.available });
      added += result.added > 0 ? 1 : 0;
    }
    toast(text.outfit.added, {
      description: p(added, text.outfit.addedDescription),
      action: { label: t.common.toCart, onClick: () => router.push(href(ROUTES.cart)) },
    });
  };

  const openSave = () => {
    const lookItems = lookItemsFromOutfit(outfit);
    if (!lookItems) {
      const missing = outfitSlots(outfit).filter((s) => !s.variantId).map((s) => s.role);
      if (missing.length > 0) {
        toast.error(text.outfit.missingSize.replace("{roles}", rolesLabel(missing)));
        focusSize(missing[0]!);
      }
      return;
    }
    setLookName(text.outfit.defaultLookName.replace("{n}", String(looks.length + 1)));
    setSaveOpen(true);
  };

  const saveLook = async () => {
    const lookItems = lookItemsFromOutfit(outfit);
    const name = lookName.trim() || text.outfit.defaultLookName.replace("{n}", String(looks.length + 1));
    if (!lookItems) return;
    setSaving(true);
    try {
      if (authenticated) {
        const job = tryOn.state.phase === "completed" ? tryOn.state.job : null;
        await wardrobeApi.createLook(name, lookItems, job?.resultUrl ? job.id : null);
        void queryClient.invalidateQueries({ queryKey: ["wardrobe", "looks"] });
        toast(text.outfit.saved);
      } else {
        useLocalLooks.getState().add(name, lookItems);
        toast(text.outfit.savedLocal, { description: session.data?.available ? text.outfit.savedLocalHint : undefined });
      }
      setSaveOpen(false);
    } catch (error) {
      toast.error(errorText(text, codeOf(error)));
    } finally {
      setSaving(false);
    }
  };

  const restoreLook = async (look: SavedLook) => {
    const missing = [...new Set(look.items.map((i) => i.productId).filter((id) => !items.has(id)))];
    let catalog = items;
    if (missing.length > 0) {
      try {
        const page = await wardrobeApi.catalog({ roles: ["tops", "bottoms", "outerwear", "sets"], ids: missing, page: 1, pageSize: 48, locale });
        register(page.items);
        catalog = new Map([...items, ...page.items.map((i) => [i.productId, i] as const)]);
      } catch {
        toast.error(text.catalog.error);
        return;
      }
    }
    const restored = outfitFromLook(look.items.filter((i) => catalog.has(i.productId)), catalog);
    setOutfit(restored);
    const firstTryOn = outfitSlots(restored).find(
      (slot) => catalog.get(slot.productId)?.tryOnAvailable && settings.allowedCategories.includes(slot.role),
    );
    setTarget(firstTryOn?.role ?? null);
    tryOn.reset();
    setPreviewMode("schematic");
    const lost = look.items.length - outfitSlots(restored).filter((s) => s.variantId).length;
    toast(text.looks.restored, { description: lost > 0 ? text.looks.partlyUnavailable : undefined });
    document.getElementById("wardrobe-preview")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const deleteLook = async (look: SavedLook) => {
    if (look.source === "local") {
      useLocalLooks.getState().remove(look.id);
      toast(text.looks.deleted);
      return;
    }
    try {
      await wardrobeApi.deleteLook(look.id);
      void queryClient.invalidateQueries({ queryKey: ["wardrobe", "looks"] });
      toast(text.looks.deleted);
    } catch (error) {
      toast.error(errorText(text, codeOf(error)));
    }
  };

  const photoState: PhotoState = { preview: photo.preview, busy: photo.busy, error: photo.error };
  const resultJob = tryOn.state.phase === "completed" ? tryOn.state.job : null;

  return (
    <div className="container-skos flex flex-col gap-8 pt-6 pb-16 xl:pt-10 xl:pb-24">
      <header className="flex flex-col gap-3 border-b-2 border-divider pb-6">
        <Kicker>{text.kicker}</Kicker>
        <h1 className="text-[32px] leading-[1.05] font-medium tracking-[-0.03em] md:text-[44px] xl:text-[56px]">{text.title}</h1>
        <p className="max-w-2xl text-[15px] leading-relaxed text-grey">{text.intro}</p>
        <p className="text-xs font-semibold tracking-[0.14em] text-accent uppercase">{text.slogan}</p>
      </header>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-8 md:grid-cols-2 md:gap-x-6 md:[grid-template-areas:'preview_outfit''catalog_catalog''tryon_looks'] xl:grid-cols-[minmax(0,5fr)_minmax(0,4fr)_minmax(0,3.4fr)] xl:grid-rows-[auto_auto_1fr] xl:gap-x-8 xl:[grid-template-areas:'catalog_preview_outfit''catalog_preview_tryon''catalog_preview_looks']">
        <div className="xl:sticky xl:top-24 xl:self-start md:[grid-area:preview]">
          <PreviewPanel
            outfit={outfit}
            items={items}
            mode={previewMode}
            onMode={setPreviewMode}
            result={resultJob}
            before={photo.preview}
            text={text}
          />
        </div>
        <div className="md:[grid-area:outfit]">
          <OutfitPanel
            outfit={outfit}
            items={items}
            onChange={(slot) => setOutfit((current) => placeInOutfit(current, slot))}
            onRemove={(role) => {
              setOutfit((current) => removeFromOutfit(current, role));
              if (target === role) setTarget(null);
            }}
            onAddToCart={addOutfitToCart}
            onSave={openSave}
            saving={saving}
            text={text}
          />
        </div>
        <div className="md:[grid-area:catalog]">
          <CatalogPanel filter={filter} onFilter={setFilter} outfit={outfit} onAdd={addItem} onItems={register} text={text} />
        </div>
        <div className="md:[grid-area:tryon]">
          <TryOnPanel
            settings={settings}
            session={session.data}
            outfit={outfit}
            items={items}
            target={target}
            onTarget={setTarget}
            photo={photoState}
            onFile={onFile}
            onRemovePhoto={() => void removePhoto()}
            machine={tryOn.state}
            quota={history.data?.quota ?? null}
            onStart={startTryOn}
            onRetry={tryOn.retry}
            onDeleteResult={() => void deleteResult()}
            onWithdraw={() => void withdrawConsent()}
            consentGranted={consentGranted}
            text={text}
          />
        </div>
        <div className="md:[grid-area:looks]">
          <LooksPanel
            looks={looks}
            loading={authenticated && serverLooks.isPending}
            error={serverLooks.isError}
            onRestore={(look) => void restoreLook(look)}
            onDelete={(look) => void deleteLook(look)}
            text={text}
          />
        </div>
      </div>

      <ConsentDialog
        open={consentOpen}
        onOpenChange={(open) => {
          setConsentOpen(open);
          if (!open) pendingFile.current = null;
        }}
        version={consent.data?.currentVersion ?? settings.consentVersion}
        retentionDays={settings.retentionDays}
        busy={consentBusy}
        error={consentError}
        onAccept={() => void acceptConsent()}
        text={text}
      />

      <SheetRoot open={saveOpen} onOpenChange={setSaveOpen}>
        <SheetContent
          side="center"
          title={text.outfit.save}
          closeLabel={text.consent.cancel}
          bodyClassName="px-4 py-5 md:px-6"
          footer={
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setSaveOpen(false)}>
                {text.consent.cancel}
              </Button>
              <Button onClick={() => void saveLook()} disabled={saving} data-testid="look-save-confirm">
                {saving ? text.outfit.saving : text.outfit.save}
              </Button>
            </div>
          }
        >
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void saveLook();
            }}
          >
            <Label>
              {text.outfit.lookName}
              <Input value={lookName} maxLength={80} onChange={(event) => setLookName(event.target.value)} autoFocus data-testid="look-name" />
            </Label>
          </form>
        </SheetContent>
      </SheetRoot>
    </div>
  );
}
