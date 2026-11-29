import type { Page, Route } from "@playwright/test";
import { test, expect, headerCart, clearStorage } from "./fixtures";

/**
 * Виртуальная примерочная. Сборка образа идёт по демо-каталогу (DATA_SOURCE=mock);
 * жизненный цикл AI-примерки проверяется на перехваченных ответах BFF — без реального AI и аккаунта.
 */
const WARDROBE = "/ru/virtual-wardrobe";
const JOB = "11111111-2222-4333-8444-555555555555";
const ASSET = "22222222-3333-4444-8555-666666666666";

test.beforeEach(async ({ page }) => {
  await clearStorage(page);
});

async function addFirst(page: Page, role: "Верх" | "Низ") {
  await page.getByRole("button", { name: role, exact: true }).click();
  await page.getByTestId("wardrobe-add").first().click();
}

async function chooseFirstSize(page: Page, testId: string) {
  const select = page.getByTestId(testId);
  const value = await select.locator("option:not([disabled]):not([value=''])").first().getAttribute("value");
  await select.selectOption(value!);
}

test("сборка образа: схема помечена «не AI», размеры обязательны, образ уходит в корзину и сохраняется", async ({ page, errors }) => {
  void errors;
  await page.goto(WARDROBE);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Виртуальная примерочная");
  await expect(page.getByText("Схематичное превью · не AI")).toBeVisible();
  // Mock-режим: AI честно недоступна, сборка работает.
  await expect(page.getByTestId("try-on-unavailable")).toContainText("AI-примерка временно недоступна");

  await addFirst(page, "Верх");
  await addFirst(page, "Низ");
  await expect(page.getByTestId("mannequin-top")).toBeAttached();
  await expect(page.getByTestId("mannequin-bottom")).toBeAttached();

  // Без размера в корзину не добавить.
  await page.getByTestId("outfit-add-to-cart").click();
  await expect(page.getByText(/Выберите размер: /)).toBeVisible();
  await expect(headerCart(page)).toHaveAttribute("data-count", "0");

  await chooseFirstSize(page, "size-select-tops");
  await chooseFirstSize(page, "size-select-bottoms");
  await page.getByTestId("outfit-add-to-cart").click();
  await expect(headerCart(page)).toHaveAttribute("data-count", "2");

  await page.getByTestId("outfit-save").click();
  await page.getByTestId("look-name").fill("Тестовый образ");
  await page.getByTestId("look-save-confirm").click();
  await expect(page.getByTestId("looks-list")).toContainText("Тестовый образ");
  await expect(page.getByTestId("looks-list")).toContainText("В этом браузере");

  // Образ переживает перезагрузку и собирается обратно.
  await page.reload();
  await page.getByRole("button", { name: "Собрать: Тестовый образ" }).click();
  await expect(page.getByTestId("outfit-slot-tops")).toBeVisible();
  await expect(page.getByTestId("outfit-slot-bottoms")).toBeVisible();
});

test("карточка товара ведёт в примерочную с этим товаром в образе", async ({ page, errors }) => {
  void errors;
  await page.goto("/ru/product/polo-iz-trikotazhnogo-khlopka");
  await page.getByTestId("pdp-try-on").click();
  await expect(page).toHaveURL(/virtual-wardrobe\?product=/);
  await expect(page.getByTestId("outfit-slot-tops")).toContainText("Поло из трикотажного хлопка");
});

// ── AI-примерка на перехваченном API ─────────────────────────────────────────

function fulfil(route: Route, body: unknown, status = 200, headers: Record<string, string> = {}) {
  return route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body), headers });
}

const file = (sig: string) => `/api/virtual-wardrobe/files/${JOB}?exp=9999999999&sig=${sig.repeat(40)}`;
const job = (status: string, extra: Record<string, unknown> = {}) => ({
  id: JOB,
  status,
  role: "tops",
  productVariantId: "v",
  productId: "p",
  originalUrl: file("a"),
  resultUrl: status === "completed" ? file("b") : null,
  errorCode: null,
  retryable: false,
  isDemo: true,
  createdAt: "2026-10-24T00:00:00Z",
  finishedAt: null,
  expiresAt: "2026-10-27T00:00:00Z",
  ...extra,
});

async function mockAi(page: Page, scenario: { start: (count: number) => [number, unknown]; poll: unknown[] }) {
  let starts = 0;
  let polls = 0;
  const seenKeys: string[] = [];
  await page.route("**/api/auth/session", (route) => fulfil(route, { available: true, authenticated: true, customer: { email: "e2e@example.com", firstName: "" } }));
  await page.route("**/api/virtual-wardrobe/settings**", async (route) => {
    const original = await (await route.fetch()).json();
    await fulfil(route, { ...original, tryOn: { enabled: true, available: true, reason: null, provider: "mock", isDemo: true }, allowedCategories: ["tops", "bottoms", "outerwear"], dailyTryOnLimit: 5, consentVersion: "2026-10-24" });
  });
  // Демо-товары помечены demo_image; для проверки жизненного цикла разрешаем примерку на перехваченном каталоге.
  await page.route("**/api/virtual-wardrobe/catalog**", async (route) => {
    const original = await (await route.fetch()).json();
    await fulfil(route, { ...original, items: original.items.map((i: Record<string, unknown>) => ({ ...i, tryOnAvailable: true, tryOnUnavailableReason: null })) });
  });
  let consent = false;
  await page.route("**/api/virtual-wardrobe/consent", (route) => {
    if (route.request().method() === "POST") consent = true;
    return fulfil(route, { granted: consent, termsVersion: consent ? "2026-10-24" : null, currentVersion: "2026-10-24", grantedAt: null });
  });
  await page.route("**/api/virtual-wardrobe/looks", (route) => fulfil(route, []));
  await page.route("**/api/virtual-wardrobe/assets", (route) =>
    fulfil(route, { id: ASSET, url: file("c"), width: 600, height: 900, expiresAt: "2026-10-27T00:00:00Z" }, 201),
  );
  await page.route("**/api/virtual-wardrobe/try-ons", (route) => {
    if (route.request().method() === "GET") return fulfil(route, { items: [], quota: { limit: 5, used: starts, remaining: 5 - starts } });
    seenKeys.push(route.request().headers()["idempotency-key"] ?? "");
    const [status, body] = scenario.start(starts++);
    return fulfil(route, body, status, status === 429 ? { "Retry-After": "3600" } : {});
  });
  await page.route(`**/api/virtual-wardrobe/try-ons/${JOB}`, (route) => {
    if (route.request().method() === "DELETE") return route.fulfill({ status: 204 });
    return fulfil(route, scenario.poll[Math.min(polls++, scenario.poll.length - 1)]);
  });
  await page.route("**/api/virtual-wardrobe/files/**", async (route) => {
    // 1×1 JPEG — достаточно, чтобы проверить, что результат показан.
    const pixel = Buffer.from(
      "/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=",
      "base64",
    );
    await route.fulfill({ status: 200, contentType: "image/jpeg", body: pixel });
  });
  return { seenKeys };
}

async function preparePhoto(page: Page) {
  await page.goto(WARDROBE);
  await addFirst(page, "Верх");
  await chooseFirstSize(page, "size-select-tops");
  await expect(page.getByTestId("try-on-panel")).toBeVisible();
  const png = await page.evaluate(async () => {
    const canvas = document.createElement("canvas");
    canvas.width = 600;
    canvas.height = 900;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#cfc8bc";
    ctx.fillRect(0, 0, 600, 900);
    return canvas.toDataURL("image/png").split(",")[1]!;
  });
  await page.getByTestId("photo-input").setInputFiles({ name: "me.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") });
  // Согласие спрашивается до загрузки фото.
  await expect(page.getByRole("dialog", { name: "Передача фото AI-сервису" })).toBeVisible();
  await expect(page.getByTestId("consent-accept")).toBeDisabled();
  await page.getByTestId("consent-checkbox").check();
  await page.getByTestId("consent-accept").click();
  await expect(page.getByAltText("Ваше фото для примерки")).toBeVisible();
}

test("AI-примерка: согласие → фото → pending → processing → результат до/после → удаление", async ({ page, errors }) => {
  void errors;
  await mockAi(page, { start: () => [202, job("pending")], poll: [job("processing"), job("completed")] });
  await preparePhoto(page);
  await page.getByTestId("try-on-start").click();
  await expect(page.getByTestId("try-on-status")).toHaveAttribute("data-phase", "completed", { timeout: 15_000 });
  await expect(page.getByTestId("try-on-result")).toContainText("Демо-результат: изображение не сгенерировано AI");
  await expect(page.getByRole("slider", { name: "Сравнение до и после" })).toBeVisible();
  await expect(page.getByText(/Визуализация приблизительная и не заменяет реальную примерку/).first()).toBeVisible();
  await page.getByTestId("try-on-delete").click();
  await expect(page.getByTestId("try-on-result")).toHaveCount(0);
});

test("AI-примерка: ошибка провайдера, повтор с новым ключом, лимит на день", async ({ page, errors }) => {
  void errors;
  const { seenKeys } = await mockAi(page, {
    start: (n) =>
      n === 0
        ? [202, job("failed", { errorCode: "provider_unavailable", retryable: true })]
        : [429, { error: { code: "daily_limit_reached", message: "" } }],
    poll: [job("failed", { errorCode: "provider_unavailable", retryable: true })],
  });
  await preparePhoto(page);
  await page.getByTestId("try-on-start").click();
  await expect(page.getByTestId("try-on-status")).toContainText("AI-сервис временно недоступен");
  await page.getByTestId("try-on-retry").click();
  await expect(page.getByTestId("try-on-status")).toContainText("Лимит примерок на сегодня исчерпан");
  expect(seenKeys).toHaveLength(2);
  expect(seenKeys[0]).not.toBe(seenKeys[1]); // провайдер ответил ошибкой → новая попытка, новый ключ
});
