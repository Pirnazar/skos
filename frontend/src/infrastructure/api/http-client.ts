import type { ZodType } from "zod";
import { DataSourceError, type DataSourceErrorKind } from "@/domain/errors";
import { apiErrorDto } from "./dto/schemas";

/**
 * Общий HTTP-клиент для REST backend. Работает и на сервере (Node/Edge), и в браузере:
 * - base URL и таймаут (AbortSignal.timeout) + внешний AbortSignal;
 * - типизированные ошибки DataSourceError по статусам 401/403/404/409/422/429/5xx;
 * - валидация ответа Zod-схемой в важных местах;
 * - точка подключения авторизации (getAccessToken / accessToken) — без хранения токенов в браузере.
 */

export type QueryValue = string | number | boolean | null | undefined | readonly (string | number)[];

export interface HttpClientOptions {
  readonly baseUrl: string;
  readonly timeoutMs: number;
  readonly defaultHeaders?: Readonly<Record<string, string>>;
  /** Будущая авторизация: токен берётся на сервере (cookie httpOnly → BFF), не из localStorage. */
  readonly getAccessToken?: () => string | undefined | Promise<string | undefined>;
  readonly fetchImpl?: typeof fetch;
  /** Повторы для идемпотентных запросов при сетевых ошибках и 5xx. */
  readonly retries?: number;
}

export interface RequestOptions<T> {
  readonly method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  readonly query?: Readonly<Record<string, QueryValue>>;
  readonly body?: unknown;
  readonly headers?: Readonly<Record<string, string>>;
  readonly signal?: AbortSignal;
  readonly schema?: ZodType<T>;
  readonly accessToken?: string;
  /** 404 → null вместо ошибки (для одиночных сущностей). */
  readonly nullOn404?: boolean;
  /** Параметры кэша Next.js для серверных fetch. */
  readonly next?: { revalidate?: number | false; tags?: string[] };
  readonly cache?: RequestCache;
}

export interface HttpClient {
  request<T>(path: string, options?: RequestOptions<T> & { nullOn404?: false }): Promise<T>;
  request<T>(path: string, options: RequestOptions<T> & { nullOn404: true }): Promise<T | null>;
}

export function buildUrl(baseUrl: string, path: string, query?: Readonly<Record<string, QueryValue>>): string {
  const base = baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`;
  const url = new URL(path.replace(/^\/+/, ""), base);
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value === undefined || value === null || value === "") continue;
    if (Array.isArray(value)) {
      if (value.length > 0) url.searchParams.set(key, value.join(","));
    } else {
      url.searchParams.set(key, String(value));
    }
  }
  return url.toString();
}

function kindForStatus(status: number): DataSourceErrorKind {
  if (status === 401) return "unauthorized";
  if (status === 403) return "forbidden";
  if (status === 404) return "not_found";
  if (status === 409) return "conflict";
  if (status === 400 || status === 422) return "validation";
  if (status === 429) return "rate_limited";
  if (status === 501) return "not_implemented";
  return "server";
}

function parseRetryAfter(header: string | null): number | undefined {
  if (!header) return undefined;
  const seconds = Number(header);
  if (Number.isFinite(seconds)) return Math.max(0, seconds);
  const date = Date.parse(header);
  return Number.isNaN(date) ? undefined : Math.max(0, Math.round((date - Date.now()) / 1000));
}

async function readBody(response: Response): Promise<unknown> {
  const text = await response.text();
  if (!text) return undefined;
  try {
    return JSON.parse(text) as unknown;
  } catch (cause) {
    throw new DataSourceError("invalid_response", "Ответ backend не является корректным JSON", {
      status: response.status,
      cause,
    });
  }
}

async function errorFromResponse(response: Response): Promise<DataSourceError> {
  let body: unknown;
  try {
    body = await readBody(response);
  } catch {
    body = undefined;
  }
  const parsed = apiErrorDto.safeParse(body);
  const kind = kindForStatus(response.status);
  return new DataSourceError(kind, parsed.success ? parsed.data.error.message : `HTTP ${response.status}`, {
    status: response.status,
    code: parsed.success ? parsed.data.error.code : undefined,
    fieldErrors: parsed.success ? parsed.data.error.fieldErrors : undefined,
    details: parsed.success ? parsed.data.error.details : body,
    retryAfterSeconds: response.status === 429 ? parseRetryAfter(response.headers.get("retry-after")) : undefined,
  });
}

function isAbortError(error: unknown, name: "AbortError" | "TimeoutError"): boolean {
  return typeof error === "object" && error !== null && "name" in error && (error as { name: unknown }).name === name;
}

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function createHttpClient(options: HttpClientOptions): HttpClient {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis);

  async function attempt<T>(path: string, req: RequestOptions<T>): Promise<T | null> {
    const method = req.method ?? "GET";
    const timeoutSignal = AbortSignal.timeout(options.timeoutMs);
    const signal = req.signal ? AbortSignal.any([req.signal, timeoutSignal]) : timeoutSignal;
    const token = req.accessToken ?? (await options.getAccessToken?.());
    const headers: Record<string, string> = {
      Accept: "application/json",
      ...options.defaultHeaders,
      ...req.headers,
    };
    if (req.body !== undefined) headers["Content-Type"] = "application/json";
    if (token) headers.Authorization = `Bearer ${token}`;

    let response: Response;
    try {
      signal.throwIfAborted();
      const init: RequestInit & { next?: RequestOptions<T>["next"] } = {
        method,
        headers,
        body: req.body === undefined ? undefined : JSON.stringify(req.body),
        signal,
      };
      if (req.cache) init.cache = req.cache;
      if (req.next) init.next = req.next;
      response = await fetchImpl(buildUrl(options.baseUrl, path, req.query), init);
    } catch (cause) {
      if (req.signal?.aborted) throw new DataSourceError("aborted", "Запрос отменён", { cause });
      if (timeoutSignal.aborted || isAbortError(cause, "TimeoutError")) {
        throw new DataSourceError("timeout", `Backend не ответил за ${options.timeoutMs} мс`, { cause });
      }
      throw new DataSourceError("network", "Не удалось связаться с backend", { cause });
    }

    if (response.status === 404 && req.nullOn404) return null;
    if (!response.ok) throw await errorFromResponse(response);

    const body = response.status === 204 ? undefined : await readBody(response);
    if (!req.schema) return body as T;
    if (body === undefined) {
      throw new DataSourceError("invalid_response", "Пустой ответ backend там, где ожидались данные", { status: response.status });
    }
    const parsed = req.schema.safeParse(body);
    if (!parsed.success) {
      throw new DataSourceError("invalid_response", "Ответ backend не соответствует контракту", {
        status: response.status,
        details: parsed.error.issues.slice(0, 10),
      });
    }
    return parsed.data;
  }

  async function request<T>(path: string, req: RequestOptions<T> = {}): Promise<T | null> {
    const idempotent = (req.method ?? "GET") === "GET";
    const maxRetries = idempotent ? (options.retries ?? 1) : 0;
    for (let i = 0; ; i++) {
      try {
        return await attempt(path, req);
      } catch (error) {
        const retryable = error instanceof DataSourceError && (error.kind === "network" || error.kind === "server");
        if (!retryable || i >= maxRetries || req.signal?.aborted) throw error;
        await delay(200 * 2 ** i);
      }
    }
  }

  return { request } as HttpClient;
}
