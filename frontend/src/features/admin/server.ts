import "server-only";
import { createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { revalidateTag } from "next/cache";
import { getServerEnv } from "@/config/server-env";
import { publicEnv } from "@/config/public-env";
const ACCESS = "skos_admin_access";
const REFRESH = "skos_admin_refresh";
type Tokens = {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  refreshExpiresIn: number;
};
const refreshes = new Map<string, Promise<Tokens | null>>();
const resources = new Set([
  "me",
  "dashboard",
  "analytics",
  "products",
  "categories",
  "collections",
  "colors",
  "sizes",
  "materials",
  "product-types",
  "size-guides",
  "inventory",
  "warehouses",
  "orders",
  "payments",
  "refunds",
  "returns",
  "customers",
  "privacy-requests",
  "promotions",
  "banners",
  "home-blocks",
  "pages",
  "faq",
  "media",
  "settings",
  "shipping-methods",
  "payment-methods",
  "staff",
  "roles",
  "audit-logs",
  "integrations",
  "compliance",
  "marking-codes",
  "virtual-wardrobe",
]);
const authRoutes = new Set(["auth/login", "auth/logout"]);
function error(status: number, message: string) {
  return NextResponse.json(
    { error: { message } },
    { status, headers: { "Cache-Control": "no-store" } },
  );
}
function cookieOptions(maxAge: number) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict" as const,
    path: "/api/admin",
    maxAge,
  };
}
function setTokens(response: NextResponse, tokens: Tokens) {
  // Keep expired access tokens until refresh expiry: backend returns 401 and triggers rotation.
  response.cookies.set(
    ACCESS,
    tokens.accessToken,
    cookieOptions(tokens.refreshExpiresIn),
  );
  response.cookies.set(
    REFRESH,
    tokens.refreshToken,
    cookieOptions(tokens.refreshExpiresIn),
  );
}
function clearSession(response: NextResponse) {
  for (const name of [ACCESS, REFRESH])
    response.cookies.set(name, "", cookieOptions(0));
}
async function upstream(path: string, init: RequestInit) {
  const env = getServerEnv();
  return fetch(`${env.BACKEND_API_BASE_URL.replace(/\/$/, "")}/admin/${path}`, {
    ...init,
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(env.BACKEND_API_TIMEOUT_MS),
  });
}
async function rotate(refreshToken: string): Promise<Tokens | null> {
  const key = createHash("sha256").update(refreshToken).digest("hex");
  const existing = refreshes.get(key);
  if (existing) return existing;
  const promise = (async () => {
    const response = await upstream("auth/refresh", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refreshToken }),
    });
    if (!response.ok) {
      if (response.status >= 500 || response.status === 429)
        throw new Error("Refresh temporarily unavailable");
      return null;
    }
    return (await response.json()) as Tokens;
  })();
  refreshes.set(key, promise);
  // Single flight + grace period for concurrent requests carrying the old cookie.
  try {
    return await promise;
  } finally {
    const timer = setTimeout(() => refreshes.delete(key), 10000);
    timer.unref();
  }
}
export async function handleAdmin(request: NextRequest, segments: string[]) {
  const path = segments.join("/");
  if (
    !segments.length ||
    segments.some(
      (s) => !/^[a-zA-Z0-9_.-]+$/.test(s) || s === "." || s === "..",
    ) ||
    !(resources.has(segments[0]!) || authRoutes.has(path))
  )
    return error(404, "Маршрут не найден");
  const mutation = !["GET", "HEAD"].includes(request.method);
  // Behind a reverse proxy (production) nextUrl reflects the internal address, so the canonical site URL is
  // accepted as well.
  const origin = request.headers.get("origin");
  const sameOrigin =
    origin === null ||
    origin === request.nextUrl.origin ||
    origin === new URL(publicEnv.siteUrl).origin;
  if (
    request.headers.get("sec-fetch-site") === "cross-site" ||
    (mutation && (request.headers.get("X-SKOS-Admin") !== "1" || !sameOrigin))
  )
    return error(403, "Запрос с другого сайта запрещён");
  if (path.startsWith("auth/") && request.method !== "POST")
    return error(405, "Используйте POST");
  try {
    if (Number(request.headers.get("content-length")) > 12 * 1024 * 1024)
      return error(413, "Файл слишком большой");
    const raw = mutation ? await request.arrayBuffer() : undefined;
    if (raw && raw.byteLength > 12 * 1024 * 1024)
      return error(413, "Файл слишком большой");
    const body: BodyInit | undefined = raw;
    const headers = new Headers();
    for (const name of ["content-type", "idempotency-key"]) {
      const value = request.headers.get(name);
      if (value) headers.set(name, value);
    }
    let access = request.cookies.get(ACCESS)?.value;
    let tokens: Tokens | null = null;
    const publicAuth = path === "auth/login";
    if (!publicAuth) {
      if (!access && request.cookies.get(REFRESH)?.value)
        tokens = await rotate(request.cookies.get(REFRESH)!.value);
      access = tokens?.accessToken ?? access;
      if (!access) {
        const response = error(401, "Войдите в админ-панель");
        clearSession(response);
        return response;
      }
      headers.set("Authorization", `Bearer ${access}`);
    }
    const endpoint = `${path}${request.nextUrl.search}`;
    let result = await upstream(endpoint, {
      method: request.method,
      headers,
      body,
    });
    if (
      result.status === 401 &&
      !publicAuth &&
      request.cookies.get(REFRESH)?.value
    ) {
      tokens = await rotate(request.cookies.get(REFRESH)!.value);
      if (tokens) {
        headers.set("Authorization", `Bearer ${tokens.accessToken}`);
        result = await upstream(endpoint, {
          method: request.method,
          headers,
          body,
        });
      }
    }
    const responseHeaders = new Headers({
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    });
    for (const name of ["content-type", "content-disposition", "retry-after"]) {
      const value = result.headers.get(name);
      if (value) responseHeaders.set(name, value);
    }
    let response: NextResponse;
    if (path.startsWith("auth/") && result.ok && path !== "auth/logout") {
      const data = await result.json();
      if (data.tokens) tokens = data.tokens;
      response = NextResponse.json(
        { status: data.status },
        { status: result.status, headers: responseHeaders },
      );
    } else
      response = new NextResponse(
        result.status === 204 ? null : await result.arrayBuffer(),
        { status: result.status, headers: responseHeaders },
      );
    if (tokens) setTokens(response, tokens);
    if (result.status === 401 || (path === "auth/logout" && result.ok))
      clearSession(response);
    if (mutation && result.ok && !path.startsWith("auth/")) {
      revalidateTag("skos-catalog", { expire: 0 });
      revalidateTag("skos-content", { expire: 0 });
    }
    return response;
  } catch (cause) {
    if (cause instanceof SyntaxError) return error(400, "Некорректный JSON");
    return error(
      502,
      "Backend недоступен. Проверьте подключение и повторите запрос.",
    );
  }
}
