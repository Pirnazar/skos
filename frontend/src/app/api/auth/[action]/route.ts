import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { isMockMode } from "@/config/server-env";
import {
  backendFetch,
  backendHeaders,
  clearCustomerSession,
  customerCall,
  isTrustedMutation,
  jsonError,
  setCustomerTokens,
  type CustomerTokens,
} from "@/lib/server/customer-session";
import { checkRateLimit } from "@/lib/server/bff";
import { isDataSourceError } from "@/domain/errors";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Вход покупателя через BFF: /api/auth/login | register | logout (POST), /api/auth/session (GET).
 * Токены backend сразу кладутся в httpOnly cookie; в ответ браузеру уходит только «вошёл / не вошёл».
 */
const loginBody = z.object({ email: z.string().email().max(254), password: z.string().min(1).max(128) });
const registerBody = loginBody.extend({
  firstName: z.string().max(60).default(""),
  consentPersonalData: z.literal(true),
  consentMarketing: z.boolean().default(false),
  locale: z.enum(["ru", "tk"]).default("ru"),
});

type Me = { email: string; firstName?: string };

async function relayError(upstream: Response) {
  const data = await upstream.json().catch(() => null);
  const error = data?.error ?? {};
  return NextResponse.json(
    { error: { code: error.code ?? "auth_failed", message: error.message ?? "", fieldErrors: error.fieldErrors } },
    { status: upstream.status, headers: { "Cache-Control": "no-store" } },
  );
}

async function session(request: NextRequest) {
  if (isMockMode()) return NextResponse.json({ available: false, authenticated: false });
  const call = await customerCall(request, "me", { method: "GET", headers: backendHeaders(request) });
  if (!call || !call.response.ok) {
    const response = NextResponse.json({ available: true, authenticated: false });
    if (call?.expired) clearCustomerSession(response);
    return response;
  }
  const me = (await call.response.json()) as Me;
  const response = NextResponse.json({
    available: true,
    authenticated: true,
    customer: { email: me.email, firstName: me.firstName ?? "" },
  });
  if (call.tokens) setCustomerTokens(response, call.tokens);
  return response;
}

export async function GET(request: NextRequest, context: { params: Promise<{ action: string }> }) {
  const { action } = await context.params;
  if (action !== "session") return jsonError(404, "not_found", "Not found");
  try {
    const response = await session(request);
    response.headers.set("Cache-Control", "no-store");
    return response;
  } catch {
    return NextResponse.json({ available: false, authenticated: false }, { headers: { "Cache-Control": "no-store" } });
  }
}

export async function POST(request: NextRequest, context: { params: Promise<{ action: string }> }) {
  const { action } = await context.params;
  if (!["login", "register", "logout"].includes(action)) return jsonError(404, "not_found", "Not found");
  if (!isTrustedMutation(request)) return jsonError(403, "forbidden", "Cross-site request");
  if (isMockMode()) return jsonError(501, "not_implemented", "Accounts require the backend (DATA_SOURCE=api)");
  try {
    checkRateLimit(request, `auth-${action}`, action === "logout" ? 30 : 10, 60_000);
    if (action === "logout") {
      const call = await customerCall(request, "customer/auth/logout", { method: "POST", headers: backendHeaders(request) });
      const response = NextResponse.json({ ok: true, revoked: call?.response.ok ?? false });
      clearCustomerSession(response);
      return response;
    }
    const raw = await request.json().catch(() => null);
    const parsed = (action === "login" ? loginBody : registerBody).safeParse(raw);
    if (!parsed.success) return jsonError(422, "validation_failed", "Invalid body");
    const headers = backendHeaders(request);
    headers.set("Content-Type", "application/json");
    const upstream = await backendFetch(`customer/auth/${action}`, {
      method: "POST",
      headers,
      body: JSON.stringify(parsed.data),
    });
    if (!upstream.ok) return relayError(upstream);
    const tokens = (await upstream.json()) as CustomerTokens;
    const response = NextResponse.json({ authenticated: true }, { status: action === "register" ? 201 : 200 });
    response.headers.set("Cache-Control", "no-store");
    setCustomerTokens(response, tokens);
    return response;
  } catch (error) {
    if (isDataSourceError(error) && error.kind === "rate_limited") {
      return jsonError(429, "rate_limited", "Too many requests", { retryAfter: error.retryAfterSeconds });
    }
    return jsonError(502, "backend_unavailable", "Backend unavailable");
  }
}
