// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { handleAdmin } from "./server";
vi.mock("@/config/server-env", () => ({
  getServerEnv: () => ({
    BACKEND_API_BASE_URL: "http://backend.test/api/v1",
    BACKEND_API_TIMEOUT_MS: 8000,
  }),
}));
vi.mock("next/cache", () => ({ revalidateTag: vi.fn() }));
const fetchMock = vi.fn<typeof fetch>();
const tokens = {
  accessToken: "access-secret",
  refreshToken: "refresh-secret",
  expiresIn: 600,
  refreshExpiresIn: 43200,
};
function request(
  path: string,
  method = "GET",
  body?: unknown,
  cookies = "",
  origin = "http://localhost:3000",
) {
  return new NextRequest(`http://localhost:3000/api/admin/${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      "X-SKOS-Admin": "1",
      ...(method !== "GET" ? { Origin: origin } : {}),
      Cookie: cookies,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}
function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}
beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockReset();
});
afterEach(() => vi.unstubAllGlobals());
describe("Admin BFF security and session integration", () => {
  it("requires authentication before contacting backend", async () => {
    const response = await handleAdmin(request("products"), ["products"]);
    expect(response.status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("blocks cross-origin writes and traversal", async () => {
    expect(
      (
        await handleAdmin(
          request("auth/login", "POST", {}, "", "https://evil.test"),
          ["auth", "login"],
        )
      ).status,
    ).toBe(403);
    expect(
      (await handleAdmin(request("products"), ["products", "..", "auth"]))
        .status,
    ).toBe(404);
    expect(
      (
        await handleAdmin(request("auth/refresh", "POST", {}), [
          "auth",
          "refresh",
        ])
      ).status,
    ).toBe(404);
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("also blocks POST requests without the CSRF header", async () => {
    const req = new NextRequest("http://localhost:3000/api/admin/auth/login", {
      method: "POST",
      headers: { Origin: "http://localhost:3000" },
    });
    expect((await handleAdmin(req, ["auth", "login"])).status).toBe(403);
  });
  it("keeps login tokens in httpOnly cookies, never JSON", async () => {
    fetchMock.mockResolvedValue(json({ status: "authenticated", tokens }));
    const response = await handleAdmin(
      request("auth/login", "POST", {
        email: "admin@example.com",
        password: "password",
      }),
      ["auth", "login"],
    );
    expect(await response.json()).toEqual({ status: "authenticated" });
    expect(response.cookies.get("skos_admin_access")?.value).toBe(
      tokens.accessToken,
    );
    expect(response.headers.get("set-cookie")).toContain("HttpOnly");
    expect(response.headers.get("set-cookie")).toContain("SameSite=strict");
    expect(response.headers.get("cache-control")).toBe("no-store");
  });
  it("does not proxy removed MFA routes", async () => {
    const response = await handleAdmin(request("auth/mfa/verify", "POST", {}), [
      "auth",
      "mfa",
      "verify",
    ]);
    expect(response.status).toBe(404);
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("rotates an expired access token and retries with the new token", async () => {
    fetchMock
      .mockResolvedValueOnce(json({ error: { message: "expired" } }, 401))
      .mockResolvedValueOnce(json(tokens))
      .mockResolvedValueOnce(json({ items: [] }));
    const response = await handleAdmin(
      request(
        "products",
        "GET",
        undefined,
        "skos_admin_access=expired; skos_admin_refresh=rotation-test",
      ),
      ["products"],
    );
    expect(response.status).toBe(200);
    expect(fetchMock.mock.calls[1]![0]).toBe(
      "http://backend.test/api/v1/admin/auth/refresh",
    );
    expect(
      new Headers(fetchMock.mock.calls[2]![1]!.headers).get("Authorization"),
    ).toBe("Bearer access-secret");
    expect(response.cookies.get("skos_admin_refresh")?.value).toBe(
      tokens.refreshToken,
    );
  });
  it("shares refresh rotation for concurrent requests", async () => {
    let rotations = 0;
    fetchMock.mockImplementation(async (url, init) => {
      if (String(url).endsWith("auth/refresh")) {
        rotations++;
        return json(tokens);
      }
      if (new Headers(init?.headers).get("Authorization") === "Bearer expired")
        return json({}, 401);
      return json({ items: [] });
    });
    const cookie =
      "skos_admin_access=expired; skos_admin_refresh=concurrent-test";
    const responses = await Promise.all(
      ["products", "orders", "customers"].map((path) =>
        handleAdmin(request(path, "GET", undefined, cookie), [path]),
      ),
    );
    expect(responses.map((r) => r.status)).toEqual([200, 200, 200]);
    expect(rotations).toBe(1);
  });
  it("preserves sessions on temporary refresh failures", async () => {
    fetchMock
      .mockResolvedValueOnce(json({}, 401))
      .mockResolvedValueOnce(json({}, 503));
    const response = await handleAdmin(
      request(
        "products",
        "GET",
        undefined,
        "skos_admin_access=expired; skos_admin_refresh=outage-test",
      ),
      ["products"],
    );
    expect(response.status).toBe(502);
    expect(response.headers.get("set-cookie")).toBeNull();
  });
  it("preserves backend permission errors and does not refresh on 403", async () => {
    fetchMock.mockResolvedValue(
      json(
        {
          error: {
            message: "Нет доступа",
            details: { missing: ["catalog.write"] },
          },
        },
        403,
      ),
    );
    const response = await handleAdmin(
      request("products", "POST", {}, "skos_admin_access=valid"),
      ["products"],
    );
    expect(response.status).toBe(403);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect((await response.json()).error.details.missing).toEqual([
      "catalog.write",
    ]);
  });
  it("forwards uploads and idempotency keys, excluding incoming secrets", async () => {
    fetchMock.mockResolvedValue(json({ id: "image" }, 201));
    const body = new FormData();
    body.set("file", new Blob(["image"], { type: "image/png" }), "image.png");
    const req = new NextRequest(
      "http://localhost:3000/api/admin/products/abc/images",
      {
        method: "POST",
        headers: {
          "X-SKOS-Admin": "1",
          Cookie: "skos_admin_access=valid",
          "Idempotency-Key": "refund-1",
          "X-Storefront-Key": "incoming-secret",
        },
        body,
      },
    );
    const response = await handleAdmin(req, ["products", "abc", "images"]);
    expect(response.status).toBe(201);
    const forwarded = new Headers(fetchMock.mock.calls[0]![1]!.headers);
    expect(forwarded.get("content-type")).toContain("multipart/form-data");
    expect(forwarded.get("idempotency-key")).toBe("refund-1");
    expect(forwarded.has("cookie")).toBe(false);
    expect(forwarded.has("X-Storefront-Key")).toBe(false);
  });
  it("revokes backend session before clearing cookies on logout", async () => {
    fetchMock.mockResolvedValue(json({ ok: true }));
    const response = await handleAdmin(
      request("auth/logout", "POST", undefined, "skos_admin_access=valid"),
      ["auth", "logout"],
    );
    expect(response.status).toBe(200);
    expect(response.cookies.get("skos_admin_refresh")?.value).toBe("");
  });
  it("preserves CSV responses and content disposition", async () => {
    fetchMock.mockResolvedValue(
      new Response("sku,name\nSKU,Shirt", {
        headers: {
          "Content-Type": "text/csv",
          "Content-Disposition": 'attachment; filename="products.csv"',
        },
      }),
    );
    const response = await handleAdmin(
      request(
        "products/export.csv",
        "GET",
        undefined,
        "skos_admin_access=valid",
      ),
      ["products", "export.csv"],
    );
    expect(await response.text()).toContain("SKU,Shirt");
    expect(response.headers.get("content-disposition")).toContain(
      "products.csv",
    );
  });
});
