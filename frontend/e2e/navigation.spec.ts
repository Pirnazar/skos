import { test, expect } from "./fixtures";

test("переключение языка сохраняет страницу и параметры", async ({ page, errors, isMobile }) => {
  void errors;
  await page.goto("/ru/catalog?category=shirts&sort=price_desc");
  if (isMobile) {
    await page.getByTestId("mobile-menu-button").click();
    await page.getByRole("dialog").getByRole("link", { name: "TK" }).click();
  } else {
    await page.locator("header").getByRole("link", { name: "TK" }).first().click();
  }
  await expect(page).toHaveURL(/\/tk\/catalog\?category=shirts&sort=price_desc$/);
  await expect(page.getByRole("heading", { level: 1, name: "Köýnekler" })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "tk");
  // В туркменском интерфейсе нет русских подписей навигации
  await expect(page.locator("header")).not.toContainText("Каталог");
});

test("мобильное меню открывается и ведёт по разделам", async ({ page, errors, isMobile }) => {
  test.skip(!isMobile, "Только для мобильной раскладки");
  void errors;
  await page.goto("/ru");
  await page.getByTestId("mobile-menu-button").click();
  const menu = page.getByRole("dialog");
  await expect(menu).toBeVisible();
  await menu.getByRole("link", { name: "Трикотаж" }).click();
  await expect(page).toHaveURL(/category=knitwear/);
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("404: неизвестная страница и несуществующий товар", async ({ page }) => {
  const response = await page.goto("/ru/no-such-page");
  expect(response?.status()).toBe(404);
  await expect(page.getByRole("heading", { name: "Страница не найдена" })).toBeVisible();
  const product = await page.goto("/ru/product/no-such-product");
  expect(product?.status()).toBe(404);
  await expect(page.getByRole("heading", { name: "Товар не найден" })).toBeVisible();
});

test("внутренние ссылки главной не ведут на 404", async ({ page, request }) => {
  await page.goto("/ru");
  const hrefs = await page.$$eval("a[href^='/']", (links) => [...new Set(links.map((a) => a.getAttribute("href") ?? ""))]);
  expect(hrefs.length).toBeGreaterThan(20);
  for (const href of hrefs) {
    const response = await request.get(href);
    expect(response.status(), href).toBeLessThan(400);
  }
});

test("SEO: canonical, hreflang и структурированные данные без выдуманных рейтингов", async ({ page }) => {
  await page.goto("/ru/product/rubashka-oksford");
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", /\/ru\/product\/rubashka-oksford$/);
  await expect(page.locator('link[rel="alternate"][hreflang="tk"]')).toHaveAttribute("href", /\/tk\/product\/rubashka-oksford$/);
  const blocks = await page.locator('script[type="application/ld+json"]').allTextContents();
  const product = blocks.map((s) => JSON.parse(s) as Record<string, unknown>).find((d) => d["@type"] === "Product");
  expect(product?.name).toBe("Рубашка оксфорд");
  expect(product).not.toHaveProperty("aggregateRating");
  expect(product).not.toHaveProperty("review");
});
