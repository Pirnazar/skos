import "server-only";
import { z } from "zod";

/**
 * Серверная конфигурация. Модуль помечен server-only: попытка импортировать его
 * в клиентский компонент сломает сборку, поэтому URL и ключи backend не утекут в браузер.
 */
const schema = z.object({
  DATA_SOURCE: z.enum(["mock", "api"]).default("mock"),
  BACKEND_API_BASE_URL: z.url().default("http://localhost:8000/api/v1"),
  BACKEND_API_TIMEOUT_MS: z.coerce.number().int().min(500).max(60_000).default(8000),
  BACKEND_API_KEY: z.string().optional(),
  MOCK_LATENCY_MS: z.coerce.number().int().min(0).max(10_000).default(0),
});

export type ServerEnv = z.infer<typeof schema>;

let cached: ServerEnv | null = null;

export function getServerEnv(): ServerEnv {
  if (cached) return cached;
  const parsed = schema.safeParse({
    DATA_SOURCE: process.env.DATA_SOURCE || undefined,
    BACKEND_API_BASE_URL: process.env.BACKEND_API_BASE_URL || undefined,
    BACKEND_API_TIMEOUT_MS: process.env.BACKEND_API_TIMEOUT_MS || undefined,
    BACKEND_API_KEY: process.env.BACKEND_API_KEY || undefined,
    MOCK_LATENCY_MS: process.env.MOCK_LATENCY_MS || undefined,
  });
  if (!parsed.success) {
    throw new Error(`Некорректные переменные окружения: ${z.prettifyError(parsed.error)}`);
  }
  cached = parsed.data;
  return cached;
}

export function isMockMode(): boolean {
  return getServerEnv().DATA_SOURCE === "mock";
}
