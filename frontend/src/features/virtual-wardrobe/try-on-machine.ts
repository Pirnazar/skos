import type { TryOnJob } from "@/domain/models/wardrobe";

/**
 * Жизненный цикл примерки в интерфейсе: validate → upload → submit → pending → processing → completed | failed.
 * Чистый reducer: недопустимые события игнорируются (например, ответ опроса после сброса или повторный старт
 * во время обработки) — UI не может «перепрыгнуть» статус.
 */
export type TryOnPhase =
  | "idle"
  | "validating"
  | "uploading"
  | "submitting"
  | "pending"
  | "processing"
  | "completed"
  | "failed";

export interface TryOnMachineState {
  readonly phase: TryOnPhase;
  readonly job: TryOnJob | null;
  readonly errorCode: string | null;
  readonly retryable: boolean;
  /** Ключ текущей попытки: при сетевой ошибке на старте повтор отправляется с тем же ключом (без двойной оплаты). */
  readonly idempotencyKey: string | null;
  /** Ошибка возникла при опросе статуса уже созданной задачи — повтор продолжает опрос, а не создаёт новую. */
  readonly failedWhilePolling: boolean;
}

export type TryOnEvent =
  | { type: "validate" }
  | { type: "upload" }
  | { type: "submit"; idempotencyKey: string }
  | { type: "job"; job: TryOnJob }
  | { type: "error"; code: string; retryable: boolean }
  | { type: "resume" }
  | { type: "reset" };

export const initialTryOnState: TryOnMachineState = {
  phase: "idle",
  job: null,
  errorCode: null,
  retryable: false,
  idempotencyKey: null,
  failedWhilePolling: false,
};

const ACTIVE: readonly TryOnPhase[] = ["validating", "uploading", "submitting", "pending", "processing"];

export function isBusy(phase: TryOnPhase): boolean {
  return ACTIVE.includes(phase);
}

const JOB_PHASE: Record<TryOnJob["status"], TryOnPhase> = {
  pending: "pending",
  processing: "processing",
  completed: "completed",
  failed: "failed",
  expired: "failed",
  deleted: "failed",
};

export function tryOnReducer(state: TryOnMachineState, event: TryOnEvent): TryOnMachineState {
  switch (event.type) {
    case "reset":
      return initialTryOnState;
    case "validate":
      return isBusy(state.phase) ? state : { ...initialTryOnState, phase: "validating" };
    case "upload":
      return state.phase === "validating" ? { ...state, phase: "uploading" } : state;
    case "submit":
      if (isBusy(state.phase) && state.phase !== "uploading" && state.phase !== "validating") return state;
      return { ...initialTryOnState, phase: "submitting", idempotencyKey: event.idempotencyKey };
    case "job": {
      if (!["submitting", "pending", "processing"].includes(state.phase)) return state;
      if (state.job && state.job.id !== event.job.id) return state;
      const phase = JOB_PHASE[event.job.status];
      // Status never goes backwards (processing → pending) even if a stale poll response arrives late.
      if (state.phase === "processing" && phase === "pending") return state;
      let errorCode: string | null = null;
      if (event.job.status === "failed") errorCode = event.job.errorCode ?? "provider_error";
      else if (event.job.status === "expired" || event.job.status === "deleted") errorCode = "expired";
      return {
        ...state,
        phase,
        job: event.job,
        errorCode,
        retryable: event.job.status === "failed" ? event.job.retryable : false,
        failedWhilePolling: false,
      };
    }
    case "error":
      if (!isBusy(state.phase)) return state;
      return {
        ...state,
        phase: "failed",
        errorCode: event.code,
        retryable: event.retryable,
        failedWhilePolling: state.job !== null && (state.phase === "pending" || state.phase === "processing"),
      };
    case "resume":
      if (state.phase !== "failed" || !state.failedWhilePolling || !state.job) return state;
      return { ...state, phase: state.job.status === "processing" ? "processing" : "pending", errorCode: null };
  }
}

/** Задержки опроса статуса: быстро в начале, затем реже (FASHN обычно отвечает за 5–17 с). */
export function pollDelay(attempt: number): number {
  const steps = [1500, 2000, 2500, 3000, 4000];
  return steps[attempt] ?? 5000;
}

export const POLL_TIMEOUT_MS = 4 * 60 * 1000;
