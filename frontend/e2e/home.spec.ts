import { test, expect } from "./fixtures";

test("главная: hero, категории ведут в каталог с фильтром", async ({ page, errors }) => {
  void errors;
  await page.goto("/");
  await expect(page).toHaveURL(/\/ru$/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Хороший стиль");
  await expect(page.getByText("SKOS Modern — Осень 2026")).toBeVisible();
  await expect(page.getByRole("link", { name: "Смотреть коллекцию" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Новая коллекция" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Выбор покупателей" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Рекомендуем" })).toBeVisible();

  const category = page.locator('section[aria-labelledby="home-categories"]').getByRole("link", { name: /^Рубашки/ }).first();
  await category.click();
  await expect(page).toHaveURL(/\/ru\/catalog\?category=shirts/);
  await expect(page.getByRole("heading", { level: 1, name: "Рубашки" })).toBeVisible();
});

test("нет горизонтального скролла на главной", async ({ page, errors }) => {
  void errors;
  await page.goto("/ru");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});
