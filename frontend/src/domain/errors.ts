/**
 * Единый тип ошибок источника данных. И mock, и HTTP-адаптеры бросают только DataSourceError,
 * поэтому UI и BFF обрабатывают ошибки одинаково независимо от режима.
 */
export type DataSourceErrorKind =
  | "unauthorized" // 401
  | "forbidden" // 403
  | "not_found" // 404
  | "conflict" // 409 — например, изменились остатки
  | "validation" // 422
  | "rate_limited" // 429
  | "server" // 5xx
  | "network"
  | "timeout"
  | "aborted"
  | "invalid_response"
  | "not_implemented"; // функция ещё не поддерживается backend

export interface DataSourceErrorOptions {
  readonly status?: number;
  readonly code?: string;
  readonly fieldErrors?: Readonly<Record<string, readonly string[]>>;
  readonly retryAfterSeconds?: number;
  readonly details?: unknown;
  readonly cause?: unknown;
}

export class DataSourceError extends Error {
  override name = "DataSourceError";
  readonly kind: DataSourceErrorKind;
  readonly status: number | undefined;
  readonly code: string | undefined;
  readonly fieldErrors: Readonly<Record<string, readonly string[]>>;
  readonly retryAfterSeconds: number | undefined;
  readonly details: unknown;

  constructor(kind: DataSourceErrorKind, message: string, options: DataSourceErrorOptions = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.kind = kind;
    this.status = options.status;
    this.code = options.code;
    this.fieldErrors = options.fieldErrors ?? {};
    this.retryAfterSeconds = options.retryAfterSeconds;
    this.details = options.details;
  }

  /** Имеет ли смысл повторить запрос (сеть, таймаут, перегрузка, 5xx). */
  get isRetryable(): boolean {
    return this.kind === "network" || this.kind === "timeout" || this.kind === "rate_limited" || this.kind === "server";
  }
}

export function isDataSourceError(error: unknown): error is DataSourceError {
  return error instanceof DataSourceError;
}

/** HTTP-статус, который BFF отдаёт браузеру для данного вида ошибки. */
export function httpStatusForKind(kind: DataSourceErrorKind): number {
  switch (kind) {
    case "unauthorized":
      return 401;
    case "forbidden":
      return 403;
    case "not_found":
      return 404;
    case "conflict":
      return 409;
    case "validation":
      return 422;
    case "rate_limited":
      return 429;
    case "not_implemented":
      return 501;
    case "timeout":
      return 504;
    case "aborted":
      return 499;
    default:
      return 502;
  }
}
