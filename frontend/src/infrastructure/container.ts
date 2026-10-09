import "server-only";
import type { Repositories } from "@/domain/contracts/repositories";
import { getServerEnv } from "@/config/server-env";
import { createHttpClient } from "./api/http-client";
import { createHttpRepositories } from "./api/adapters";
import { createMockRepositories } from "./mock/adapters";

/**
 * Единственная точка выбора источника данных. Страницы, BFF и серверные компоненты
 * получают репозитории отсюда и не знают, mock это или REST.
 */
let instance: Repositories | null = null;

export function getRepositories(): Repositories {
  if (instance) return instance;
  const env = getServerEnv();
  if (env.DATA_SOURCE === "api") {
    const http = createHttpClient({
      baseUrl: env.BACKEND_API_BASE_URL,
      timeoutMs: env.BACKEND_API_TIMEOUT_MS,
      defaultHeaders: env.BACKEND_API_KEY ? { "X-Storefront-Key": env.BACKEND_API_KEY } : undefined,
    });
    instance = createHttpRepositories(http);
  } else {
    instance = createMockRepositories({ latencyMs: env.MOCK_LATENCY_MS });
  }
  return instance;
}

export function dataSourceMode(): "mock" | "api" {
  return getServerEnv().DATA_SOURCE;
}
