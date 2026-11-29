import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { isMockMode } from "@/config/server-env";
import { isDataSourceError } from "@/domain/errors";
import { isWardrobeRole, type WardrobeRole } from "@/domain/models/wardrobe";
import { getRepositories } from "@/infrastructure/container";
import { assetDto, consentDto, lookDto, tryOnDto, tryOnListDto } from "@/infrastructure/api/dto/wardrobe";
import { mapAsset, mapLook, mapTryOn } from "@/infrastructure/mappers/wardrobe";
import { bffContext, errorResponse } from "@/lib/server/bff";
import {
  backendFetch,
  backendHeaders,
  clearCustomerSession,
  customerCall,
  isTrustedMutation,
  jsonError,
  setCustomerTokens,
} from "@/lib/server/customer-session";

/**
 * BFF примерочной: /api/virtual-wardrobe/* → backend /public|customer/virtual-wardrobe/*.
 * Разрешены только перечисленные маршруты; токен покупателя берётся из httpOnly cookie на сервере;
 * ответы проходят Zod-валидацию и переводятся в доменные модели, ссылки на файлы — на этот же origin.
 * Фото, токены и подписи никогда не пишутся в логи.
 */
const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024 + 64 * 1024; // backend limit + multipart overhead

type Mapper = (data: unknown) => unknown;
interface CustomerRoute {
  readonly method: string;
  readonly pattern: RegExp;
  readonly map?: Mapper;
  readonly timeoutMs?: number;
}

const job = (data: unknown) => mapTryOn(tryOnDto.parse(data));
const look = (data: unknown) => mapLook(lookDto.parse(data));
const CUSTOMER_ROUTES: readonly CustomerRoute[] = [
  { method: "POST", pattern: /^assets$/, map: (d) => mapAsset(assetDto.parse(d)), timeoutMs: 30_000 },
  { method: "DELETE", pattern: new RegExp(`^assets/${UUID}$`) },
  { method: "GET", pattern: /^consent$/, map: (d) => consentDto.parse(d) },
  { method: "POST", pattern: /^consent$/, map: (d) => consentDto.parse(d) },
  { method: "DELETE", pattern: /^consent$/ },
  {
    method: "GET",
    pattern: /^try-ons$/,
    map: (d) => {
      const list = tryOnListDto.parse(d);
      return { items: list.items.map(mapTryOn), quota: list.quota };
    },
  },
  { method: "POST", pattern: /^try-ons$/, map: job },
  { method: "GET", pattern: new RegExp(`^try-ons/${UUID}$`), map: job },
  { method: "DELETE", pattern: new RegExp(`^try-ons/${UUID}$`) },
  { method: "GET", pattern: /^looks$/, map: (d) => z.array(lookDto).parse(d).map(mapLook) },
  { method: "POST", pattern: /^looks$/, map: look },
  { method: "POST", pattern: /^looks\/import$/, map: (d) => z.array(lookDto).parse(d).map(mapLook) },
  { method: "PATCH", pattern: new RegExp(`^looks/${UUID}$`), map: look },
  { method: "DELETE", pattern: new RegExp(`^looks/${UUID}$`) },
];

function rolesParam(raw: string | null): WardrobeRole[] {
  const roles = (raw ?? "").split(",").filter(isWardrobeRole);
  return roles.length > 0 ? roles : ["tops", "bottoms", "outerwear", "sets"];
}

function intParam(raw: string | null, fallback: number, max: number): number {
  const value = Number(raw);
  return Number.isInteger(value) && value >= 1 ? Math.min(value, max) : fallback;
}

async function publicRoute(request: NextRequest, path: string): Promise<NextResponse | null> {
  const ctx = bffContext(request);
  const params = request.nextUrl.searchParams;
  if (path === "settings") {
    const settings = await getRepositories().wardrobe.getSettings(ctx);
    return NextResponse.json(settings, { headers: { "Cache-Control": "private, max-age=30" } });
  }
  if (path === "catalog") {
    const ids = (params.get("ids") ?? "").split(",").filter((id) => /^[\w-]{1,120}$/.test(id)).slice(0, 48);
    const page = await getRepositories().wardrobe.listCatalog(
      {
        roles: rolesParam(params.get("role")),
        productIds: ids.length > 0 ? ids : undefined,
        page: intParam(params.get("page"), 1, 1000),
        pageSize: intParam(params.get("pageSize"), 24, 48),
      },
      ctx,
    );
    return NextResponse.json(page, { headers: { "Cache-Control": "private, max-age=30" } });
  }
  const file = new RegExp(`^files/(${UUID})$`).exec(path);
  if (file) {
    const exp = params.get("exp") ?? "";
    const sig = params.get("sig") ?? "";
    if (isMockMode() || !/^\d{1,12}$/.test(exp) || !/^[0-9a-f]{20,64}$/.test(sig)) {
      return jsonError(404, "file_expired", "File not found");
    }
    const upstream = await backendFetch(`public/virtual-wardrobe/files/${file[1]}?exp=${exp}&sig=${sig}`, {
      method: "GET",
      headers: backendHeaders(request),
    });
    if (!upstream.ok) return jsonError(upstream.status === 403 ? 403 : 404, "file_expired", "Link expired");
    return new NextResponse(await upstream.arrayBuffer(), {
      status: 200,
      headers: {
        "Content-Type": "image/jpeg",
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "no-referrer",
        "X-Robots-Tag": "noindex",
      },
    });
  }
  return null;
}

async function customerRoute(request: NextRequest, path: string, route: CustomerRoute): Promise<NextResponse> {
  if (isMockMode()) {
    return jsonError(501, "account_unavailable", "Personal fitting room requires the backend (DATA_SOURCE=api)");
  }
  const headers = backendHeaders(request);
  let body: BodyInit | undefined;
  if (route.method !== "GET" && route.method !== "DELETE") {
    if (Number(request.headers.get("content-length")) > MAX_UPLOAD_BYTES) {
      return jsonError(413, "file_too_large", "File too large");
    }
    const raw = await request.arrayBuffer();
    if (raw.byteLength > MAX_UPLOAD_BYTES) return jsonError(413, "file_too_large", "File too large");
    body = raw;
    const contentType = request.headers.get("content-type");
    if (contentType) headers.set("Content-Type", contentType);
  }
  const key = request.headers.get("idempotency-key");
  if (key && /^[\w\-:.]{8,100}$/.test(key)) headers.set("Idempotency-Key", key);
  const call = await customerCall(request, `customer/virtual-wardrobe/${path}`, {
    method: route.method,
    headers,
    body,
    timeoutMs: route.timeoutMs,
  });
  if (!call) return jsonError(401, "unauthorized", "Sign in to use the personal fitting room");
  const { response: upstream } = call;
  let response: NextResponse;
  if (upstream.status === 204) {
    response = new NextResponse(null, { status: 204 });
  } else {
    const data = await upstream.json().catch(() => null);
    if (!upstream.ok) {
      const error = (data as { error?: Record<string, unknown> } | null)?.error ?? {};
      response = NextResponse.json(
        {
          error: {
            code: typeof error.code === "string" ? error.code : "upstream_error",
            message: typeof error.message === "string" ? error.message : "",
            details: error.details,
            fieldErrors: error.fieldErrors,
          },
        },
        { status: upstream.status >= 500 && upstream.status !== 503 ? 502 : upstream.status },
      );
      const retryAfter = upstream.headers.get("retry-after");
      if (retryAfter) response.headers.set("Retry-After", retryAfter);
    } else {
      response = NextResponse.json(route.map ? route.map(data) : data, { status: upstream.status });
      const replayed = upstream.headers.get("idempotent-replayed");
      if (replayed) response.headers.set("Idempotent-Replayed", replayed);
    }
  }
  response.headers.set("Cache-Control", "no-store");
  if (call.tokens) setCustomerTokens(response, call.tokens);
  if (call.expired) clearCustomerSession(response);
  return response;
}

export async function handleWardrobe(request: NextRequest, segments: string[]): Promise<NextResponse> {
  if (segments.some((s) => !/^[\w.-]+$/.test(s) || s === "." || s === "..")) {
    return jsonError(404, "not_found", "Route not found");
  }
  const path = segments.join("/");
  if (!isTrustedMutation(request)) return jsonError(403, "forbidden", "Cross-site request");
  try {
    if (request.method === "GET") {
      const response = await publicRoute(request, path);
      if (response) return response;
    }
    const route = CUSTOMER_ROUTES.find((r) => r.method === request.method && r.pattern.test(path));
    if (!route) return jsonError(404, "not_found", "Route not found");
    return await customerRoute(request, path, route);
  } catch (error) {
    if (error instanceof z.ZodError) {
      console.error("[bff:virtual-wardrobe] upstream contract mismatch", { path, issues: error.issues.length });
      return jsonError(502, "invalid_response", "Upstream error");
    }
    if (isDataSourceError(error)) return errorResponse(error);
    if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
      return jsonError(504, "timeout", "Backend timeout");
    }
    return jsonError(502, "backend_unavailable", "Backend unavailable");
  }
}
