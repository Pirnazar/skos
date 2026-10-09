import { test, expect } from "./fixtures";

test("каталог: фильтры синхронизируются с URL и восстанавливаются после перезагрузки", async ({ page, errors, isMobile }) => {
  void errors;
  await page.goto("/ru/catalog");
  await expect(page.getByTestId("catalog-count")).toHaveText("Найдено 16 товаров");

  await page.goto("/ru/catalog?category=shirts&size=M&sort=price_asc");
  await expect(page.getByRole("heading", { level: 1, name: "Рубашки" })).toBeVisible();
  const cards = page.getByTestId("product-card");
  await expect(cards).toHaveCount(3);
  // Сортировка по возрастанию цены: 390 → 410 → 420
  await expect(cards.first()).toContainText("Рубашка из льна");

  await page.reload();
  await expect(cards).toHaveCount(3);
  if (!isMobile) {
    await expect(page.getByRole("combobox").filter({ hasText: "Цена по возрастанию" })).toHaveValue("price_asc");
    // Снимаем фильтр размера чипом
    await page.getByRole("button", { name: "Убрать фильтр: M" }).click();
    await expect(page).not.toHaveURL(/size=M/);
  }
});

test("каталог: применение фильтров через панель", async ({ page, errors, isMobile }) => {
  void errors;
  await page.goto("/ru/catalog");
  if (isMobile) await page.getByTestId("open-filters").click();
  const scope = isMobile ? page.getByRole("dialog") : page.locator("#catalog-filters");
  await scope.getByRole("checkbox", { name: /Трикотаж/ }).check();
  await expect(page).toHaveURL(/category=knitwear/);
  await expect(page.getByTestId("catalog-count")).toHaveText("Найдено 2 товара");
  await scope.getByRole("switch", { name: "Только в наличии" }).click();
  await expect(page).toHaveURL(/in_stock=1/);
  if (isMobile) await page.getByRole("button", { name: /Показать 2 товара/ }).click();
  await expect(page.getByTestId("product-card")).toHaveCount(2);
});

test("каталог: пустая выдача и сброс", async ({ page, errors }) => {
  void errors;
  await page.goto("/ru/catalog?q=несуществующийтовар");
  await expect(page.getByRole("heading", { name: /ничего не найдено/ })).toBeVisible();
  await page.getByRole("button", { name: "Сбросить все" }).first().click();
  await expect(page.getByTestId("product-card").first()).toBeVisible();
});

test("поиск по названию и характеристикам", async ({ page, errors }) => {
  void errors;
  await page.goto("/ru/catalog?q=льняная рубашка");
  await expect(page.getByTestId("product-card")).toHaveCount(1);
  await expect(page.getByTestId("product-card")).toContainText("Рубашка из льна");
});
