"use client";

import type { Locale } from "@/domain/models/common";
import type {
  SavedLook,
  SavedLookItem,
  TryOnConsentState,
  TryOnJob,
  TryOnQuota,
  UploadedPhoto,
  WardrobeCatalogPage,
  WardrobeRole,
  WardrobeSettings,
} from "@/domain/models/wardrobe";

/**
 * Типизированный клиент браузера → BFF /api/virtual-wardrobe. Ответы уже приведены BFF к доменным моделям.
 * Ошибки — WardrobeApiError с кодом backend (consent_required, daily_limit_reached, …) для понятных сообщений.
 */
export class WardrobeApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly details?: unknown,
    readonly retryAfterSeconds?: number,
  ) {
    super(code);
    this.name = "WardrobeApiError";
  }

  get isNetwork() {
    return this.status === 0;
  }
}

const BASE = "/api/virtual-wardrobe/";

async function call<T>(
  path: string,
  init: { method?: string; body?: unknown; form?: FormData; idempotencyKey?: string; signal?: AbortSignal; timeoutMs?: number } = {},
): Promise<T> {
  const method = init.method ?? "GET";
  const headers: Record<string, string> = { Accept: "application/json" };
  if (method !== "GET") headers["X-SKOS-Request"] = "1";
  if (init.body !== undefined) headers["Content-Type"] = "application/json";
  if (init.idempotencyKey) headers["Idempotency-Key"] = init.idempotencyKey;
  const timeout = AbortSignal.timeout(init.timeoutMs ?? 20_000);
  let response: Response;
  try {
    response = await fetch(`${BASE}${path}`, {
      method,
      headers,
      credentials: "same-origin",
      cache: "no-store",
      body: init.form ?? (init.body === undefined ? undefined : JSON.stringify(init.body)),
      signal: init.signal ? AbortSignal.any([init.signal, timeout]) : timeout,
    });
  } catch (cause) {
    if (init.signal?.aborted) throw cause;
    throw new WardrobeApiError(0, timeout.aborted ? "timeout" : "network");
  }
  if (response.status === 204) return undefined as T;
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const error = (data as { error?: { code?: string; details?: unknown } } | null)?.error;
    const retryAfter = Number(response.headers.get("retry-after"));
    throw new WardrobeApiError(
      response.status,
      error?.code ?? (response.status === 429 ? "rate_limited" : "generic"),
      error?.details,
      Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : undefined,
    );
  }
  return data as T;
}

export const wardrobeApi = {
  settings: (locale: Locale) => call<WardrobeSettings>(`settings?locale=${locale}`),
  catalog(params: { roles: readonly WardrobeRole[]; page: number; pageSize: number; ids?: readonly string[]; locale: Locale }, signal?: AbortSignal) {
    const query = new URLSearchParams({ role: params.roles.join(","), page: String(params.page), pageSize: String(params.pageSize), locale: params.locale });
    if (params.ids && params.ids.length > 0) query.set("ids", params.ids.join(","));
    return call<WardrobeCatalogPage>(`catalog?${query.toString()}`, { signal });
  },
  uploadPhoto(file: Blob, filename: string) {
    const form = new FormData();
    form.append("file", file, filename);
    return call<UploadedPhoto>("assets", { method: "POST", form, timeoutMs: 60_000 });
  },
  deletePhoto: (id: string) => call<void>(`assets/${id}`, { method: "DELETE" }),
  consent: () => call<TryOnConsentState>("consent"),
  grantConsent: (termsVersion: string) => call<TryOnConsentState>("consent", { method: "POST", body: { termsVersion } }),
  revokeConsent: () => call<{ ok: boolean }>("consent", { method: "DELETE" }),
  startTryOn: (assetId: string, productVariantId: string, idempotencyKey: string) =>
    call<TryOnJob>("try-ons", { method: "POST", body: { assetId, productVariantId }, idempotencyKey, timeoutMs: 30_000 }),
  tryOn: (id: string, signal?: AbortSignal) => call<TryOnJob>(`try-ons/${id}`, { signal }),
  tryOns: () => call<{ items: TryOnJob[]; quota: TryOnQuota }>("try-ons"),
  deleteTryOn: (id: string) => call<void>(`try-ons/${id}`, { method: "DELETE" }),
  looks: () => call<SavedLook[]>("looks"),
  createLook: (name: string, items: readonly SavedLookItem[], previewTryOnId?: string | null) =>
    call<SavedLook>("looks", {
      method: "POST",
      body: {
        name,
        items: items.map((i) => ({ productVariantId: i.variantId, role: i.role })),
        ...(previewTryOnId ? { previewTryOnId } : {}),
      },
    }),
  importLooks: (looks: ReadonlyArray<{ clientRef: string; name: string; items: readonly SavedLookItem[] }>) =>
    call<SavedLook[]>("looks/import", {
      method: "POST",
      body: {
        looks: looks.map((l) => ({
          name: l.name,
          clientRef: l.clientRef,
          items: l.items.map((i) => ({ productVariantId: i.variantId, role: i.role })),
        })),
      },
    }),
  deleteLook: (id: string) => call<void>(`looks/${id}`, { method: "DELETE" }),
};

export interface CustomerSession {
  readonly available: boolean;
  readonly authenticated: boolean;
  readonly customer?: { email: string; firstName: string };
}

export async function fetchSession(): Promise<CustomerSession> {
  try {
    const response = await fetch("/api/auth/session", { cache: "no-store", credentials: "same-origin" });
    if (!response.ok) return { available: false, authenticated: false };
    return (await response.json()) as CustomerSession;
  } catch {
    return { available: false, authenticated: false };
  }
}

export function newIdempotencyKey(): string {
  return `tryon-${crypto.randomUUID()}`;
}
