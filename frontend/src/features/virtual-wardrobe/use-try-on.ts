"use client";

import { useCallback, useEffect, useReducer, useRef } from "react";
import type { TryOnJob } from "@/domain/models/wardrobe";
import { WardrobeApiError, newIdempotencyKey, wardrobeApi } from "./api";
import { POLL_TIMEOUT_MS, initialTryOnState, isBusy, pollDelay, tryOnReducer } from "./try-on-machine";

const MAX_POLL_NETWORK_ERRORS = 4;

function codeOf(error: unknown): { code: string; retryable: boolean } {
  if (error instanceof WardrobeApiError) {
    const retryable =
      error.isNetwork || error.status >= 500 || ["timeout", "rate_limited", "service_limit_reached", "too_many_active_jobs"].includes(error.code);
    return { code: error.code, retryable };
  }
  return { code: "generic", retryable: true };
}

/**
 * Запуск примерки и опрос статуса с backoff. Повтор после сетевой ошибки отправляет тот же Idempotency-Key
 * (backend вернёт ту же задачу), после ошибки провайдера — новый ключ (новая попытка).
 */
export function useTryOn(onFinished?: (job: TryOnJob) => void) {
  const [state, dispatch] = useReducer(tryOnReducer, initialTryOnState);
  const pollAbort = useRef<AbortController | null>(null);
  const lastRequest = useRef<{ assetId: string; variantId: string } | null>(null);
  const finished = useRef(onFinished);
  useEffect(() => {
    finished.current = onFinished;
  }, [onFinished]);

  const stopPolling = useCallback(() => {
    pollAbort.current?.abort();
    pollAbort.current = null;
  }, []);

  useEffect(() => stopPolling, [stopPolling]);

  const poll = useCallback(
    async (job: TryOnJob) => {
      stopPolling();
      const controller = new AbortController();
      pollAbort.current = controller;
      const startedAt = Date.now();
      let attempt = 0;
      let networkErrors = 0;
      let current = job;
      while (!controller.signal.aborted && (current.status === "pending" || current.status === "processing")) {
        if (Date.now() - startedAt > POLL_TIMEOUT_MS) {
          dispatch({ type: "error", code: "timeout", retryable: true });
          return;
        }
        await new Promise((resolve) => setTimeout(resolve, pollDelay(attempt++)));
        if (controller.signal.aborted) return;
        try {
          current = await wardrobeApi.tryOn(job.id, controller.signal);
          networkErrors = 0;
          dispatch({ type: "job", job: current });
        } catch (error) {
          if (controller.signal.aborted) return;
          const { code, retryable } = codeOf(error);
          if (retryable && ++networkErrors <= MAX_POLL_NETWORK_ERRORS) continue;
          dispatch({ type: "error", code, retryable });
          return;
        }
      }
      if (!controller.signal.aborted) finished.current?.(current);
    },
    [stopPolling],
  );

  const submit = useCallback(
    async (assetId: string, variantId: string, idempotencyKey: string) => {
      lastRequest.current = { assetId, variantId };
      dispatch({ type: "submit", idempotencyKey });
      try {
        const job = await wardrobeApi.startTryOn(assetId, variantId, idempotencyKey);
        dispatch({ type: "job", job });
        await poll(job);
      } catch (error) {
        const { code, retryable } = codeOf(error);
        dispatch({ type: "error", code, retryable });
      }
    },
    [poll],
  );

  const start = useCallback(
    (assetId: string, variantId: string) => {
      if (isBusy(state.phase)) return;
      void submit(assetId, variantId, newIdempotencyKey());
    },
    [state.phase, submit],
  );

  const retry = useCallback(() => {
    if (state.phase !== "failed") return;
    if (state.failedWhilePolling && state.job) {
      dispatch({ type: "resume" });
      void poll(state.job);
      return;
    }
    const request = lastRequest.current;
    if (!request) return;
    // The job was never created (network / timeout before the answer) → same key, no double charge.
    const sameKey = state.job === null && state.idempotencyKey !== null && state.retryable;
    void submit(request.assetId, request.variantId, sameKey ? state.idempotencyKey! : newIdempotencyKey());
  }, [poll, state, submit]);

  const reset = useCallback(() => {
    stopPolling();
    dispatch({ type: "reset" });
  }, [stopPolling]);

  return { state, start, retry, reset, dispatch };
}
