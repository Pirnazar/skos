import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import type { z } from "zod";
import { DataSourceError, httpStatusForKind, isDataSourceError } from "@/domain/errors";
import { isLocale, type Locale, type RequestContext } from "@/domain/models/common";
import { isEnabledMarket, publicEnv } from "@/config/public-env";
import { DEFAULT_LOCALE } from "@/i18n/config";
import { MARKET_COOKIE } from "@/lib/market-cookie";

/** Утилиты BFF (Route Handlers): контекст запроса, разбор тела, единый формат ошибок. */

export function bffContext(request: NextRequest): RequestContext {
  const locale = request.nextUrl.searchParams.get("locale");
  const market = request.cookies.get(MARKET_COOKIE)?.value;
  return {
    locale: (isLocale(locale) ? locale : DEFAULT_LOCALE) as Locale,
    market: isEnabledMarket(market) ? market : publicEnv.defaultMarket,
    signal: request.signal,
  };
}

export async function parseJsonBody<T>(request: NextRequest, schema: z.ZodType<T>): Promise<T> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    throw new DataSourceError("validation", "Тело запроса должно быть JSON", { status: 400, code: "invalid_json" });
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw new DataSourceError("validation", "Некорректное тело запроса", {
      status: 422,
      code: "invalid_body",
      details: parsed.error.issues.slice(0, 10).map((i) => ({ path: i.path.join("."), message: i.message })),
    });
  }
  return parsed.data;
}

export function errorResponse(error: unknown): NextResponse {
  if (isDataSourceError(error)) {
    const status = httpStatusForKind(error.kind);
    // Детали ошибок backend наружу не пробрасываем — только безопасные поля.
    const safeDetails = error.kind === "conflict" || error.kind === "validation" ? error.details : undefined;
    const headers: Record<string, string> = {};
    if (error.retryAfterSeconds !== undefined) headers["Retry-After"] = String(error.retryAfterSeconds);
    return NextResponse.json(
      {
        error: {
          code: error.code ?? error.kind,
          message: error.kind === "server" || error.kind === "invalid_response" ? "Upstream error" : error.message,
          fieldErrors: Object.keys(error.fieldErrors).length > 0 ? error.fieldErrors : undefined,
          details: safeDetails,
        },
      },
      { status, headers },
    );
  }
  console.error("[bff] unexpected error", error);
  return NextResponse.json({ error: { code: "internal", message: "Internal error" } }, { status: 500 });
}

export function noStore(response: NextResponse): NextResponse {
  response.headers.set("Cache-Control", "no-store");
  return response;
}

/** Простейший лимит частоты по IP для чувствительных POST (в памяти процесса; в production — на шлюзе). */
const buckets = new Map<string, { count: number; resetAt: number }>();

export function checkRateLimit(request: NextRequest, key: string, limit: number, windowMs: number): void {
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "local";
  const id = `${key}:${ip}`;
  const now = Date.now();
  const bucket = buckets.get(id);
  if (!bucket || bucket.resetAt < now) {
    buckets.set(id, { count: 1, resetAt: now + windowMs });
    return;
  }
  bucket.count += 1;
  if (bucket.count > limit) {
    throw new DataSourceError("rate_limited", "Too many requests", {
      status: 429,
      retryAfterSeconds: Math.ceil((bucket.resetAt - now) / 1000),
    });
  }
}

export const ORDER_COOKIE = "skos-order";
