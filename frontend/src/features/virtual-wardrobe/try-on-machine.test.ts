import { describe, expect, it } from "vitest";
import type { TryOnJob } from "@/domain/models/wardrobe";
import { initialTryOnState, pollDelay, tryOnReducer, type TryOnEvent, type TryOnMachineState } from "./try-on-machine";

const job = (status: TryOnJob["status"], extra: Partial<TryOnJob> = {}): TryOnJob => ({
  id: "job-1",
  status,
  role: "tops",
  productVariantId: "v",
  productId: "p",
  originalUrl: null,
  resultUrl: status === "completed" ? "/api/virtual-wardrobe/files/x" : null,
  errorCode: null,
  retryable: false,
  isDemo: true,
  createdAt: "2026-10-24T00:00:00Z",
  finishedAt: null,
  expiresAt: "2026-10-27T00:00:00Z",
  ...extra,
});

const run = (events: TryOnEvent[], from: TryOnMachineState = initialTryOnState) => events.reduce(tryOnReducer, from);

describe("try-on lifecycle", () => {
  it("validate → upload → submit → pending → processing → completed", () => {
    const state = run([
      { type: "validate" },
      { type: "upload" },
      { type: "submit", idempotencyKey: "k-1" },
      { type: "job", job: job("pending") },
      { type: "job", job: job("processing") },
      { type: "job", job: job("completed") },
    ]);
    expect(state.phase).toBe("completed");
    expect(state.errorCode).toBeNull();
    expect(state.job?.resultUrl).toBeTruthy();
  });

  it("ignores invalid transitions", () => {
    // A late poll response cannot move processing back to pending.
    const processing = run([{ type: "submit", idempotencyKey: "k" }, { type: "job", job: job("processing") }]);
    expect(tryOnReducer(processing, { type: "job", job: job("pending") }).phase).toBe("processing");
    // A second start while a job runs is ignored; a job answer without a request is ignored.
    expect(tryOnReducer(processing, { type: "submit", idempotencyKey: "other" })).toBe(processing);
    expect(tryOnReducer(initialTryOnState, { type: "job", job: job("completed") })).toBe(initialTryOnState);
    // Another job's answer cannot overwrite the current one.
    expect(tryOnReducer(processing, { type: "job", job: { ...job("completed"), id: "job-2" } })).toBe(processing);
    // Upload only after validation; errors only while busy.
    expect(tryOnReducer(initialTryOnState, { type: "upload" })).toBe(initialTryOnState);
    expect(tryOnReducer(initialTryOnState, { type: "error", code: "x", retryable: true })).toBe(initialTryOnState);
  });

  it("maps provider failures and expired results", () => {
    const failed = run([
      { type: "submit", idempotencyKey: "k" },
      { type: "job", job: job("failed", { errorCode: "moderation_failed", retryable: false }) },
    ]);
    expect([failed.phase, failed.errorCode, failed.retryable]).toEqual(["failed", "moderation_failed", false]);
    const expired = run([{ type: "submit", idempotencyKey: "k" }, { type: "job", job: job("expired") }]);
    expect([expired.phase, expired.errorCode]).toEqual(["failed", "expired"]);
  });

  it("network failure while polling resumes the same job; failure before the job keeps the key", () => {
    const polling = run([{ type: "submit", idempotencyKey: "k-7" }, { type: "job", job: job("processing") }]);
    const lost = tryOnReducer(polling, { type: "error", code: "network", retryable: true });
    expect(lost.failedWhilePolling).toBe(true);
    expect(tryOnReducer(lost, { type: "resume" }).phase).toBe("processing");

    const beforeJob = run([{ type: "submit", idempotencyKey: "k-8" }, { type: "error", code: "network", retryable: true }]);
    expect(beforeJob.failedWhilePolling).toBe(false);
    expect(beforeJob.idempotencyKey).toBe("k-8"); // retry re-sends the same key → no double charge
    expect(tryOnReducer(beforeJob, { type: "resume" })).toBe(beforeJob);
  });

  it("polls fast first, then backs off", () => {
    expect(pollDelay(0)).toBeLessThan(pollDelay(4));
    expect(pollDelay(50)).toBe(5000);
  });
});
