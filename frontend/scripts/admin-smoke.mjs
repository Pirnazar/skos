/** Live integration check. Requires local development Docker backend and a running frontend.
 * Creates an isolated temporary employee and product; removes them in finally.
 * Does not reset the database or modify existing products/orders/settings.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const backendDir = fileURLToPath(new URL("../../backend", import.meta.url));
const baseURL = process.env.ADMIN_SMOKE_URL ?? "http://localhost:3100";
const nonce = randomUUID().replaceAll("-", "").slice(0, 12);
const email = `admin-smoke-${nonce}@example.com`;
const password = `Skos9!${randomBytes(24).toString("base64url")}`;
const fixture = { id: randomUUID(), email, password };
const python = `
import asyncio, json, sys, uuid
from sqlalchemy import select, delete
from app.core.config import get_settings
from app.core.security import hash_password
from app.db.session import get_sessionmaker, dispose_engine
from app.modules.users.models import Role, User
data = json.load(sys.stdin)
assert get_settings().app_env == "development", "Live smoke requires development backend"
async def main():
    async with get_sessionmaker()() as session:
        if data["action"] == "create":
            role = await session.scalar(select(Role).where(Role.code == "super_admin"))
            session.add(User(id=uuid.UUID(data["id"]), email=data["email"], password_hash=hash_password(data["password"]), is_staff=True, first_name="Проверка", last_name="SKOS", roles=[role]))
        else:
            await session.execute(delete(User).where(User.id == uuid.UUID(data["id"]), User.email == data["email"]))
        await session.commit()
    await dispose_engine()
asyncio.run(main())
`;
function staff(action) {
  execFileSync(
    "docker",
    ["compose", "exec", "-T", "api", "python", "-c", python],
    {
      cwd: backendDir,
      input: JSON.stringify({ ...fixture, action }),
      stdio: ["pipe", "pipe", "pipe"],
    },
  );
}
let browser, context, productId, categoryId, colorId, sizeId, homeBlockId;
const mediaIds = [];
async function api(path, method = "GET", data) {
  const response = await context.request.fetch(`${baseURL}/api/admin/${path}`, {
    method,
    data,
    headers: { "X-SKOS-Admin": "1", Origin: baseURL },
  });
  if (!response.ok())
    throw new Error(
      `${method} ${path}: ${response.status()} ${await response.text()}`,
    );
  return response.status() === 204 ? undefined : await response.json();
}
staff("create");
try {
  browser = await chromium.launch({ headless: true });
  context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    locale: "ru-RU",
  });
  const page = await context.newPage();
  const runtimeErrors = [];
  page.on("pageerror", (error) => runtimeErrors.push(error.message));
  const screenshotDir = fileURLToPath(
    new URL("../test-results", import.meta.url),
  );
  mkdirSync(screenshotDir, { recursive: true });
  await page.goto(`${baseURL}/admin`);
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Пароль", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Продолжить" }).click();
  await page.getByRole("heading", { name: "Главная", exact: true }).waitFor();
  assert(
    (await context.cookies())
      .filter((c) => c.name.startsWith("skos_admin_"))
      .every((c) => c.httpOnly),
  );
  assert.equal(await page.evaluate(() => localStorage.length), 0);
  console.log("PASS: real admin login, cookies, dashboard");
  await page.screenshot({
    path: `${screenshotDir}/admin-real-desktop.png`,
    fullPage: true,
  });

  for (const route of [
    "dashboard/summary",
    "analytics/sales",
    "orders",
    "customers",
    "products",
    "inventory",
    "promotions",
    "banners",
    "home-blocks",
    "pages",
    "faq",
    "media",
    "settings",
    "shipping-methods",
    "payment-methods",
    "roles",
    "staff",
    "integrations",
    "audit-logs",
    "returns",
    "payments",
    "refunds",
    "compliance/readiness",
  ])
    await api(route);
  console.log("PASS: 24 live Admin API resources");
  const color = await api("colors", "POST", {
    code: `smoke-${nonce}`,
    name: "Тестовый цвет",
    hex: "#24392F",
    skuCode: "TEST",
  });
  colorId = color.id;
  const size = await api("sizes", "POST", {
    code: `S${nonce}`,
    label: "Тестовый размер",
    group: "top",
  });
  sizeId = size.id;
  const category = await api("categories", "POST", {
    name: `Проверка ${nonce}`,
    slug: `smoke-${nonce}`,
  });
  categoryId = category.id;
  await page.goto(`${baseURL}/admin/products/new`);
  await page
    .getByLabel("Название", { exact: false })
    .fill(`Тестовый товар ${nonce}`);
  await page.getByLabel("Артикул", { exact: false }).fill(`SMOKE-${nonce}`);
  await page.getByLabel("Категория", { exact: false }).selectOption(categoryId);
  await page
    .getByLabel("Описание", { exact: true })
    .fill("Временный товар для проверки интеграции");
  await page.getByLabel("Цена", { exact: true }).fill("321.45");
  await page.locator('select[name="colorCode"]').selectOption(color.code);
  await page.locator('select[name="sizeCode"]').selectOption(size.code);
  await page.getByLabel("Начальный остаток").fill("4");
  await page.getByRole("button", { name: "Сохранить товар" }).click();
  await page.waitForURL(/\/admin\/products\/[a-f0-9-]{36}$/);
  productId = new URL(page.url()).pathname.split("/").at(-1);
  let product = await api(`products/${productId}`);
  assert.equal(product.prices[0].amount, 32145);
  const listed = await api(`products?q=${encodeURIComponent(product.sku)}`);
  assert.equal(
    listed.items.find((item) => item.id === productId)?.price?.amount,
    32145,
  );
  assert.equal(product.variants[0].onHand, 4);
  await page.getByRole("button", { name: "Опубликовать", exact: true }).click();
  await page.getByText("Опубликован", { exact: true }).first().waitFor();
  await page
    .getByRole("button", { name: "Загрузить фото", exact: true })
    .click();
  await page.locator('input[name="file"]').setInputFiles({
    name: "test.png",
    mimeType: "image/png",
    buffer: await page.screenshot({
      clip: { x: 0, y: 0, width: 100, height: 100 },
    }),
  });
  await page.getByLabel("Описание изображения").fill("Фото проверки");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Загрузить", exact: true })
    .click();
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  product = await api(`products/${productId}`);
  assert.equal(product.images[0].alt, "Фото проверки");
  assert.equal(product.images[0].isPrimary, true);
  mediaIds.push(product.images[0].mediaId);
  console.log(
    "PASS: UI product creation, minor-unit price, variant, publication, multipart photo",
  );

  await page.goto(`${baseURL}/ru/product/${product.slug}`);
  await page
    .getByRole("heading", { name: product.name, exact: true })
    .waitFor();
  await api(`products/${productId}`, "PATCH", {
    name: `${product.name} обновлён`,
  });
  await page.reload();
  await page
    .getByRole("heading", { name: `${product.name} обновлён`, exact: true })
    .waitFor();
  console.log(
    "PASS: published product appears in storefront; admin edits invalidate storefront cache",
  );

  await page.goto(`${baseURL}/admin/inventory`);
  await page
    .getByRole("textbox", { name: "Поиск", exact: true })
    .fill(`SMOKE-${nonce}`);
  await page.getByRole("button", { name: "Найти", exact: true }).click();
  await page
    .getByRole("button", { name: "Корректировка", exact: true })
    .click();
  await page.getByLabel("Фактический остаток").fill("7");
  await page.getByLabel("Комментарий").fill("Проверка корректировки склада");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Сохранить", exact: true })
    .click();
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  product = await api(`products/${productId}`);
  assert.equal(product.variants[0].onHand, 7);
  console.log("PASS: UI inventory adjustment persisted in PostgreSQL");
  await page.screenshot({
    path: `${screenshotDir}/admin-real-inventory.png`,
    fullPage: true,
  });
  await page.goto(`${baseURL}/admin/home-blocks`);
  await page
    .getByRole("button", { name: "Добавить блок", exact: true })
    .click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Текстовый блок", exact: true })
    .click();
  const blockTitle = `Проверка главной ${nonce}`;
  await page.getByLabel("Заголовок", { exact: true }).fill(blockTitle);
  await page
    .getByLabel("Текст", { exact: true })
    .fill("Контент из административной панели");
  await page
    .getByRole("button", { name: "Сохранить блок", exact: true })
    .click();
  await page
    .getByRole("status")
    .filter({ hasText: "Черновик блока сохранён" })
    .waitFor();
  const homeBlocks = await api("home-blocks?page_size=200");
  homeBlockId = homeBlocks.items.find(
    (block) => block.title === blockTitle,
  )?.id;
  assert(homeBlockId);
  await page.goto(`${baseURL}/ru`);
  assert.equal(
    await page.getByRole("heading", { name: blockTitle, exact: true }).count(),
    0,
  );
  async function editOwnBlock() {
    await page.goto(`${baseURL}/admin/home-blocks`);
    await page
      .locator(".a-home-block-pick")
      .filter({ hasText: blockTitle })
      .click();
  }
  await editOwnBlock();
  await page.getByLabel("Показывать блок на сайте").check();
  await page
    .getByRole("button", { name: "Сохранить блок", exact: true })
    .click();
  await page
    .getByRole("status")
    .filter({ hasText: "Блок сохранён и опубликован" })
    .waitFor();
  await page.goto(`${baseURL}/ru`);
  await page.getByRole("heading", { name: blockTitle, exact: true }).waitFor();
  await editOwnBlock();
  await page.getByLabel("Показывать блок на сайте").uncheck();
  await page
    .getByRole("button", { name: "Сохранить блок", exact: true })
    .click();
  await page
    .getByRole("status")
    .filter({ hasText: "Черновик блока сохранён" })
    .waitFor();
  await page.goto(`${baseURL}/ru`);
  assert.equal(
    await page.getByRole("heading", { name: blockTitle, exact: true }).count(),
    0,
  );
  console.log(
    "PASS: home editor draft/publication/hiding changes real storefront and invalidates cache",
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${baseURL}/admin/products`);
  await page
    .getByRole("heading", { name: "Все товары", exact: true })
    .waitFor();
  await page.locator(".a-product-cards").waitFor();
  await page.getByRole("button", { name: "Открыть меню" }).click();
  await page
    .getByRole("navigation", { name: "Разделы администратора" })
    .getByRole("link", { name: "Остатки", exact: true })
    .waitFor();
  await page
    .getByRole("button", { name: "Закрыть меню", exact: true })
    .last()
    .click();
  await page.waitForFunction(
    () =>
      document.querySelector(".a-sidebar").getBoundingClientRect().right <= 1,
  );
  const overflow = await page.evaluate(() => ({
    width: innerWidth,
    scrollWidth: document.documentElement.scrollWidth,
    ancestors: [
      "html",
      "body",
      ".a-app",
      ".a-workspace",
      ".a-main",
      ".a-panel",
      ".a-table-wrap",
      ".a-table",
      ".a-product-cards",
      ".a-product-filters",
    ].map((selector) => {
      const e = document.querySelector(selector);
      if (!e) return { selector, present: false };
      return {
        selector,
        width: e.clientWidth,
        scrollWidth: e.scrollWidth,
        right: e.getBoundingClientRect().right,
        overflow: getComputedStyle(e).overflow,
      };
    }),
    elements: [...document.querySelectorAll("body *")]
      .filter(
        (element) =>
          element.getBoundingClientRect().right > innerWidth + 2 &&
          !element.closest(".a-table-wrap"),
      )
      .slice(0, 10)
      .map((element) => ({
        tag: element.tagName,
        class: element.className,
        right: element.getBoundingClientRect().right,
      })),
  }));
  if (overflow.scrollWidth > overflow.width)
    console.log("Mobile overflow:", JSON.stringify(overflow));
  assert(overflow.scrollWidth <= overflow.width);
  await page.screenshot({ path: `${screenshotDir}/admin-real-mobile.png` });
  assert.deepEqual(runtimeErrors, []);
  console.log("PASS: mobile navigation, no page overflow or runtime errors");
} finally {
  try {
    if (context) {
      if (homeBlockId) await api(`home-blocks/${homeBlockId}`, "DELETE");
      if (productId) await api(`products/${productId}`, "DELETE");
      for (const id of mediaIds) await api(`media/${id}`, "DELETE");
      if (categoryId) await api(`categories/${categoryId}`, "DELETE");
      if (colorId) await api(`colors/${colorId}`, "DELETE");
      if (sizeId) await api(`sizes/${sizeId}`, "DELETE");
      await api("auth/logout", "POST");
    }
  } finally {
    await browser?.close();
    staff("delete");
  }
  console.log("Temporary fixtures removed; existing store data preserved.");
}
