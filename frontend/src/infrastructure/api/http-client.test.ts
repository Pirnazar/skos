import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { DataSourceError } from "@/domain/errors";
import { buildUrl, createHttpClient } from "./http-client";

function jsonResponse(body: unknown, init: ResponseInit = {}): Response {
  return new Response(body === undefined ? null : JSON.stringify(body), {
    status: init.status ?? 200,
    headers: { "Content-Type": "application/json", ...(init.headers ?? {}) },
  });
}

function client(fetchImpl: typeof fetch, retries = 0) {
  return createHttpClient({ baseUrl: "https://api.example.test/api/v1", timeoutMs: 1000, fetchImpl, retries });
}

async function catchError(promise: Promise<unknown>): Promise<DataSourceError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof DataSourceError) return error;
    throw error;
  }
  throw new Error("Ожидалась ошибка");
}

describe("buildUrl", () => {
  it("склеивает base URL, путь и query, пропуская пустые значения", () => {
    expect(buildUrl("https://x.test/api/v1", "/storefront/products", { size: ["M", "L"], q: "", page: 2, x: undefined })).toBe(
      "https://x.test/api/v1/storefront/products?size=M%2CL&page=2",
    );
  });
});

describe("http-client", () => {
  it("валидирует ответ схемой", async () => {
    const http = client(vi.fn(async () => jsonResponse({ id: "1" })));
    await expect(http.request("x", { schema: z.object({ id: z.string() }) })).resolves.toEqual({ id: "1" });
    const bad = client(vi.fn(async () => jsonResponse({ id: 1 })));
    expect((await catchError(bad.request("x", { schema: z.object({ id: z.string() }) }))).kind).toBe("invalid_response");
  });

  it("пустой ответ там, где ожидались данные, — invalid_response", async () => {
    const http = client(vi.fn(async () => new Response(null, { status: 204 })));
    expect((await catchError(http.request("x", { schema: z.object({}) }))).kind).toBe("invalid_response");
  });

  it("некорректный JSON — invalid_response", async () => {
    const http = client(vi.fn(async () => new Response("<html>", { status: 200 })));
    expect((await catchError(http.request("x"))).kind).toBe("invalid_response");
  });

  it.each([
    [401, "unauthorized"],
    [403, "forbidden"],
    [404, "not_found"],
    [409, "conflict"],
    [422, "validation"],
    [429, "rate_limited"],
    [500, "server"],
    [503, "server"],
  ] as const)("HTTP %i → %s", async (status, kind) => {
    const http = client(vi.fn(async () => jsonResponse({ error: { code: "x", message: "m" } }, { status })));
    expect((await catchError(http.request("x"))).kind).toBe(kind);
  });

  it("422: поля ошибок, 429: Retry-After", async () => {
    const http = client(
      vi.fn(async () => jsonResponse({ error: { code: "validation_failed", message: "bad", fieldErrors: { email: ["email"] } } }, { status: 422 })),
    );
    const error = await catchError(http.request("x", { method: "POST", body: {} }));
    expect(error.fieldErrors).toEqual({ email: ["email"] });

    const limited = client(vi.fn(async () => jsonResponse(undefined, { status: 429, headers: { "Retry-After": "30" } })));
    expect((await catchError(limited.request("x"))).retryAfterSeconds).toBe(30);
  });

  it("404 → null при nullOn404", async () => {
    const http = client(vi.fn(async () => jsonResponse(undefined, { status: 404 })));
    await expect(http.request("x", { nullOn404: true })).resolves.toBeNull();
  });

  it("сетевая ошибка → network, повтор для GET", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new TypeError("fetch failed");
    });
    const error = await catchError(client(fetchImpl, 1).request("x"));
    expect(error.kind).toBe("network");
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("POST не повторяется автоматически", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ error: { code: "x", message: "m" } }, { status: 502 }));
    await catchError(client(fetchImpl, 3).request("x", { method: "POST", body: {} }));
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("отмена запроса вызывающей стороной → aborted", async () => {
    const controller = new AbortController();
    const fetchImpl = vi.fn(
      (_url: string | URL | Request, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
        }),
    );
    const promise = client(fetchImpl as unknown as typeof fetch).request("x", { signal: controller.signal });
    controller.abort();
    expect((await catchError(promise)).kind).toBe("aborted");
  });

  it("передаёт токен авторизации, если он есть", async () => {
    const fetchImpl = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => jsonResponse({}));
    await client(fetchImpl as unknown as typeof fetch).request("me", { accessToken: "t0ken" });
    const headers = fetchImpl.mock.calls[0]?.[1]?.headers as Record<string, string>;
    expect(headers.Authorization).toBe("Bearer t0ken");
  });
});
