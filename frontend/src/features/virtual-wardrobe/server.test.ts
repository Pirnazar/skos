// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const env = { DATA_SOURCE: "api" as "api" | "mock" };
vi.mock("@/config/server-env", () => ({
  getServerEnv: () => ({
    DATA_SOURCE: env.DATA_SOURCE,
    BACKEND_API_BASE_URL: "http://backend.test/api/v1",
    BACKEND_API_TIMEOUT_MS: 8000,
    BACKEND_API_KEY: "storefront-key",
    MOCK_LATENCY_MS: 0,
  }),
  isMockMode: () => env.DATA_SOURCE === "mock",
}));

const { handleWardrobe } = await import("./server");
const fetchMock = vi.fn<typeof fetch>();
const JOB = "11111111-2222-4333-8444-555555555555";

function request(path: string, method = "GET", body?: unknown, extra: Record<string, string> = {}) {
  return new NextRequest(`http://localhost:3000/api/virtual-wardrobe/${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...(method !== "GET" ? { Origin: "http://localhost:3000", "X-SKOS-Request": "1" } : {}),
      Cookie: "skos_access=access-token; skos_refresh=refresh-token",
      "x-forwarded-for": "203.0.113.7",
      ...extra,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });

const backendJob = {
  id: JOB,
  status: "completed",
  role: "tops",
  category: "tops",
  productVariantId: "v1",
  productId: "p1",
  originalUrl: `files/${JOB}?exp=1792822230&sig=${"a".repeat(40)}`,
  resultUrl: `files/${JOB}?exp=1792822230&sig=${"b".repeat(40)}`,
  errorCode: null,
  retryable: false,
  isDemo: true,
  provider: "mock",
  createdAt: "2026-10-24T00:00:00Z",
  finishedAt: "2026-10-24T00:00:10Z",
  expiresAt: "2026-10-27T00:00:00Z",
};

beforeEach(() => {
  env.DATA_SOURCE = "api";
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockReset();
});
afterEach(() => vi.unstubAllGlobals());

describe("virtual wardrobe BFF", () => {
  it("allows only listed routes and blocks traversal and cross-site writes", async () => {
    expect((await handleWardrobe(request("admin/stats"), ["admin", "stats"])).status).toBe(404);
    expect((await handleWardrobe(request("looks"), ["looks", "..", "admin"])).status).toBe(404);
    expect((await handleWardrobe(request("try-ons/not-a-uuid"), ["try-ons", "not-a-uuid"])).status).toBe(404);
    const crossSite = request("looks", "POST", { name: "x" }, { Origin: "https://evil.test" });
    expect((await handleWardrobe(crossSite, ["looks"])).status).toBe(403);
    const noHeader = new NextRequest("http://localhost:3000/api/virtual-wardrobe/looks", {
      method: "POST",
      headers: { Origin: "http://localhost:3000" },
      body: "{}",
    });
    expect((await handleWardrobe(noHeader, ["looks"])).status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("requires a session and never calls backend without it", async () => {
    const anonymous = new NextRequest(`http://localhost:3000/api/virtual-wardrobe/try-ons/${JOB}`);
    const response = await handleWardrobe(anonymous, ["try-ons", JOB]);
    expect(response.status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("forwards the token, client IP and idempotency key, and rewrites file links to this origin", async () => {
    fetchMock.mockResolvedValueOnce(json(backendJob, 202, { "Idempotent-Replayed": "true" }));
    const response = await handleWardrobe(
      request("try-ons", "POST", { assetId: JOB, productVariantId: "v1" }, { "Idempotency-Key": "tryon-1234567890" }),
      ["try-ons"],
    );
    expect(response.status).toBe(202);
    expect(response.headers.get("Idempotent-Replayed")).toBe("true");
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    const body = await response.json();
    expect(body.resultUrl).toBe(`/api/virtual-wardrobe/files/${JOB}?exp=1792822230&sig=${"b".repeat(40)}`);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("http://backend.test/api/v1/customer/virtual-wardrobe/try-ons");
    const headers = new Headers(init!.headers);
    expect(headers.get("Authorization")).toBe("Bearer access-token");
    expect(headers.get("Idempotency-Key")).toBe("tryon-1234567890");
    expect(headers.get("X-Client-IP")).toBe("203.0.113.7");
    expect(headers.get("X-Storefront-Key")).toBe("storefront-key");
  });

  it("rotates an expired access token once and stores the new cookies", async () => {
    fetchMock
      .mockResolvedValueOnce(json({ error: { code: "unauthorized" } }, 401))
      .mockResolvedValueOnce(json({ accessToken: "new-access", refreshToken: "new-refresh", expiresIn: 900, refreshExpiresIn: 86400 }))
      .mockResolvedValueOnce(json({ items: [], quota: { limit: 5, used: 0, remaining: 5 } }));
    const response = await handleWardrobe(request("try-ons"), ["try-ons"]);
    expect(response.status).toBe(200);
    expect(fetchMock.mock.calls[1]![0]).toBe("http://backend.test/api/v1/customer/auth/refresh");
    expect(response.cookies.get("skos_access")?.value).toBe("new-access");
    expect(response.cookies.get("skos_access")?.httpOnly).toBe(true);
  });

  it("passes backend error codes and Retry-After through, hides upstream 5xx details", async () => {
    fetchMock.mockResolvedValueOnce(
      json({ error: { code: "daily_limit_reached", message: "Лимит", details: { limit: 5 } } }, 429, { "Retry-After": "3600" }),
    );
    const limited = await handleWardrobe(request("try-ons", "POST", { assetId: JOB, productVariantId: "v" }), ["try-ons"]);
    expect(limited.status).toBe(429);
    expect(limited.headers.get("Retry-After")).toBe("3600");
    expect((await limited.json()).error.code).toBe("daily_limit_reached");

    fetchMock.mockResolvedValueOnce(json({ ...backendJob, resultUrl: "https://evil.test/x.jpg" }));
    const invalid = await handleWardrobe(request(`try-ons/${JOB}`), ["try-ons", JOB]);
    expect(invalid.status).toBe(502); // contract violation: links must be our signed paths
  });

  it("in mock mode the personal fitting room is honestly unavailable", async () => {
    env.DATA_SOURCE = "mock";
    const response = await handleWardrobe(request("looks"), ["looks"]);
    expect(response.status).toBe(501);
    expect((await response.json()).error.code).toBe("account_unavailable");
    const settings = await handleWardrobe(request("settings"), ["settings"]);
    expect((await settings.json()).tryOn).toMatchObject({ available: false, reason: "demo_mode" });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
