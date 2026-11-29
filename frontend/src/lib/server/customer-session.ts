import "server-only";
import { createHash } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { getServerEnv } from "@/config/server-env";
import { publicEnv } from "@/config/public-env";

/**
 * Сессия покупателя в BFF. Токены backend хранятся только в httpOnly cookie (никогда в localStorage / JS):
 * access — короткий, refresh — с ротацией (single flight, как в админке). Браузер не видит ни токены, ни backend.
 */
export const CUSTOMER_ACCESS = "skos_access";
export const CUSTOMER_REFRESH = "skos_refresh";

export type CustomerTokens = {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  refreshExpiresIn: number;
};

function cookieOptions(maxAge: number) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge,
  };
}

export function setCustomerTokens(response: NextResponse, tokens: CustomerTokens) {
  // The access cookie lives as long as the refresh token: an expired access token makes backend answer 401,
  // which triggers rotation here.
  response.cookies.set(CUSTOMER_ACCESS, tokens.accessToken, cookieOptions(tokens.refreshExpiresIn));
  response.cookies.set(CUSTOMER_REFRESH, tokens.refreshToken, cookieOptions(tokens.refreshExpiresIn));
}

export function clearCustomerSession(response: NextResponse) {
  for (const name of [CUSTOMER_ACCESS, CUSTOMER_REFRESH]) response.cookies.set(name, "", cookieOptions(0));
}

/** Заголовки BFF → backend: сервисный ключ витрины и адрес покупателя (для честных лимитов по IP). */
export function backendHeaders(request: NextRequest): Headers {
  const env = getServerEnv();
  const headers = new Headers({ Accept: "application/json" });
  if (env.BACKEND_API_KEY) headers.set("X-Storefront-Key", env.BACKEND_API_KEY);
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || request.headers.get("x-real-ip");
  if (ip) headers.set("X-Client-IP", ip.slice(0, 64));
  const language = request.headers.get("accept-language");
  if (language) headers.set("Accept-Language", language.slice(0, 100));
  return headers;
}

export function backendUrl(path: string): string {
  return `${getServerEnv().BACKEND_API_BASE_URL.replace(/\/$/, "")}/${path.replace(/^\//, "")}`;
}

export async function backendFetch(path: string, init: RequestInit & { timeoutMs?: number }): Promise<Response> {
  const env = getServerEnv();
  return fetch(backendUrl(path), {
    ...init,
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(init.timeoutMs ?? env.BACKEND_API_TIMEOUT_MS),
  });
}

const refreshes = new Map<string, Promise<CustomerTokens | null>>();

async function rotate(request: NextRequest, refreshToken: string): Promise<CustomerTokens | null> {
  const key = createHash("sha256").update(refreshToken).digest("hex");
  const existing = refreshes.get(key);
  if (existing) return existing;
  const promise = (async () => {
    const headers = backendHeaders(request);
    headers.set("Content-Type", "application/json");
    const response = await backendFetch("customer/auth/refresh", {
      method: "POST",
      headers,
      body: JSON.stringify({ refreshToken }),
    });
    if (!response.ok) {
      if (response.status >= 500 || response.status === 429) throw new Error("Refresh temporarily unavailable");
      return null;
    }
    return (await response.json()) as CustomerTokens;
  })();
  refreshes.set(key, promise);
  try {
    return await promise;
  } finally {
    const timer = setTimeout(() => refreshes.delete(key), 10_000);
    timer.unref?.();
  }
}

export interface CustomerCall {
  readonly response: Response;
  /** Новые токены после ротации — их нужно записать в cookie ответа. */
  readonly tokens: CustomerTokens | null;
  /** Сессия недействительна — cookie нужно очистить. */
  readonly expired: boolean;
}

/** Запрос к backend от имени покупателя: access из cookie, при 401 — одна ротация refresh и повтор. */
export async function customerCall(
  request: NextRequest,
  path: string,
  init: { method: string; headers: Headers; body?: BodyInit; timeoutMs?: number },
): Promise<CustomerCall | null> {
  const refreshToken = request.cookies.get(CUSTOMER_REFRESH)?.value;
  let access = request.cookies.get(CUSTOMER_ACCESS)?.value;
  let tokens: CustomerTokens | null = null;
  if (!access && refreshToken) {
    tokens = await rotate(request, refreshToken);
    access = tokens?.accessToken;
  }
  if (!access) return null;
  init.headers.set("Authorization", `Bearer ${access}`);
  let response = await backendFetch(path, init);
  if (response.status === 401 && refreshToken && !tokens) {
    tokens = await rotate(request, refreshToken);
    if (tokens) {
      init.headers.set("Authorization", `Bearer ${tokens.accessToken}`);
      response = await backendFetch(path, init);
    }
  }
  return { response, tokens, expired: response.status === 401 };
}

/** Защита от CSRF для изменяющих запросов: тот же origin + собственный заголовок (не отправляется с чужих сайтов). */
export function isTrustedMutation(request: NextRequest): boolean {
  if (request.headers.get("sec-fetch-site") === "cross-site") return false;
  if (["GET", "HEAD"].includes(request.method)) return true;
  const origin = request.headers.get("origin");
  const sameOrigin =
    origin === null || origin === request.nextUrl.origin || origin === new URL(publicEnv.siteUrl).origin;
  return sameOrigin && request.headers.get("X-SKOS-Request") === "1";
}

export function jsonError(status: number, code: string, message: string, extra: Record<string, unknown> = {}) {
  return NextResponse.json({ error: { code, message, ...extra } }, { status, headers: { "Cache-Control": "no-store" } });
}
