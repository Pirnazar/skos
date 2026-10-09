import { test, expect, headerCart, clearStorage } from "./fixtures";

const POLO = "/ru/product/polo-iz-trikotazhnogo-khlopka";

test.beforeEach(async ({ page }) => {
  await clearStorage(page);
});

test("товар: без размера добавить нельзя, недоступные размеры заблокированы", async ({ page, errors, isMobile }) => {
  void errors;
  await page.goto(POLO);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Поло из трикотажного хлопка");
  await expect(page.getByText("Арт. SK-P01")).toBeVisible();
  // Экрю XXL — остаток 0
  await expect(page.getByRole("radio", { name: /^Размер XXL · Нет в наличии/ }).first()).toBeDisabled();

  await page.getByTestId("add-to-cart").click();
  if (isMobile) {
    await expect(page.getByRole("dialog", { name: "Выберите размер" })).toBeVisible();
    await page.keyboard.press("Escape");
  } else {
    await expect(page.getByRole("alert").filter({ hasText: "Выберите размер, чтобы продолжить" })).toBeVisible();
  }
  await expect(headerCart(page)).toHaveAttribute("data-count", "0");

  // Белый цвет: размера S нет в этом цвете
  await page.getByRole("radio", { name: "Белый" }).click();
  await expect(page).toHaveURL(/color=white/);
  await expect(page.getByRole("radio", { name: /^Размер S · Нет в этом цвете/ }).first()).toBeDisabled();
});

test("корзина: одинаковый вариант объединяется, разные размеры — отдельные позиции, остаток ограничивает количество", async ({ page, errors }) => {
  void errors;
  await page.goto(POLO);
  await page.getByRole("radio", { name: /^Размер M ·/ }).first().click();
  await page.getByTestId("add-to-cart").click();
  await expect(headerCart(page)).toHaveAttribute("data-count", "1");
  await page.getByTestId("add-to-cart").click();
  await expect(headerCart(page)).toHaveAttribute("data-count", "2");

  // Размер L: остаток 3 → количество нельзя увеличить выше 3
  await page.getByRole("radio", { name: /^Размер L ·/ }).first().click();
  const plus = page.getByRole("button", { name: "Увеличить количество" }).first();
  await plus.click();
  await plus.click();
  await expect(page.getByTestId("pdp-quantity").first()).toHaveText("3");
  await expect(plus).toBeDisabled();
  await page.getByTestId("add-to-cart").click();
  await expect(headerCart(page)).toHaveAttribute("data-count", "5");

  await page.goto("/ru/cart");
  const lines = page.getByTestId("cart-line");
  await expect(lines).toHaveCount(2);
  await expect(lines.nth(0)).toContainText("Экрю");
  await expect(lines.nth(0).getByTestId("cart-quantity").first()).toHaveText("2");
  await expect(lines.nth(1).getByTestId("cart-quantity").first()).toHaveText("3");
  // 2 × 350 + 3 × 350 = 1 750 TMT
  await expect(page.getByTestId("cart-total")).toHaveText("1 750 TMT");

  // Позиция L уже на максимуме остатка
  await expect(lines.nth(1).locator('button[aria-label="Увеличить количество"]:visible')).toBeDisabled();
  // Уменьшаем M до 1
  await lines.nth(0).locator('button[aria-label="Уменьшить количество"]:visible').click();
  await expect(lines.nth(0).getByTestId("cart-quantity").first()).toHaveText("1");
  await expect(page.getByTestId("cart-total")).toHaveText("1 400 TMT");
  await expect(headerCart(page)).toHaveAttribute("data-count", "4");
});

test("корзина: смена размера проверяет остаток и объединяет позиции", async ({ page, errors }) => {
  void errors;
  await page.goto(POLO);
  await page.getByRole("radio", { name: /^Размер M ·/ }).first().click();
  await page.getByTestId("add-to-cart").click();
  await page.getByRole("radio", { name: /^Размер L ·/ }).first().click();
  await page.getByTestId("add-to-cart").click();
  await expect(headerCart(page)).toHaveAttribute("data-count", "2");
  await page.goto("/ru/cart");
  const lines = page.getByTestId("cart-line");
  await expect(lines).toHaveCount(2);
  const select = lines.nth(0).getByRole("combobox");
  // XXL экрю закончился — опция заблокирована
  await expect(select.locator("option", { hasText: "XXL" })).toHaveAttribute("disabled", "");
  // M → L: позиции объединяются
  await select.selectOption({ label: "L" });
  await expect(lines).toHaveCount(1);
  await expect(lines.first().getByTestId("cart-quantity").first()).toHaveText("2");
});

test("оформление тестового заказа: валидация, email, демо-подтверждение", async ({ page, errors }) => {
  void errors;
  await page.goto("/ru/product/rubashka-iz-lna");
  await page.getByRole("radio", { name: /^Размер M ·/ }).first().click();
  await page.getByTestId("add-to-cart").click();
  await expect(headerCart(page)).toHaveAttribute("data-count", "1");

  await page.goto("/ru/cart");
  await page.getByTestId("to-checkout").click();
  await expect(page).toHaveURL(/\/ru\/checkout/);
  await expect(page.getByText(/Демонстрационный режим/).first()).toBeVisible();
  await expect(page.getByTestId("checkout-total")).toHaveText("390 TMT");

  // Пустая форма — ошибки
  await page.getByTestId("submit-order").click();
  await expect(page.getByText("Укажите имя")).toBeVisible();
  await expect(page.getByText(/требуют внимания/)).toBeVisible();

  await page.getByLabel("Имя *").fill("Мерген");
  await page.getByLabel("Фамилия *").fill("Атаев");
  await page.getByLabel("Телефон *").fill("+993 65 12 34 56");
  await page.getByLabel(/^Эл\. почта/).fill("mergen@");
  await page.getByLabel("Регион *").selectOption({ label: "Ашхабад" });
  await page.getByLabel("Город / населённый пункт *").fill("Ашхабад");
  await page.getByLabel("Адрес *").fill("ул. Примерная, 10, кв. 5");
  await page.getByRole("checkbox", { name: /согласие на обработку персональных данных/ }).check();
  await page.getByRole("checkbox", { name: /условиями продажи/ }).check();
  await page.getByTestId("submit-order").click();
  await expect(page.getByText("Укажите корректный адрес эл. почты", { exact: false })).toBeVisible();

  await page.getByLabel(/^Эл\. почта/).fill("mergen@example.com");
  // Онлайн-оплата не подключена
  await expect(page.getByRole("radio", { name: /Онлайн-оплата картой/ })).toBeDisabled();
  await page.getByTestId("submit-order").click();

  await expect(page).toHaveURL(/\/ru\/order\/success\?order=/);
  const success = page.getByTestId("order-success");
  await expect(success).toContainText("Тестовый заказ оформлен.");
  await expect(page.getByTestId("order-number")).toHaveText(/^DEMO-\d{6}$/);
  await expect(success).toContainText("mergen@example.com");
  await expect(page.getByRole("status").filter({ hasText: "Демонстрационный сценарий" })).toBeVisible();
  await expect(headerCart(page)).toHaveAttribute("data-count", "0");

  // Персональные данные не попали в localStorage
  const storage = await page.evaluate(() => JSON.stringify(window.localStorage));
  expect(storage).not.toContain("mergen");
  expect(storage).not.toContain("+993");
});

test("подтверждение не показывает чужой или несуществующий заказ; есть статус ошибки", async ({ page, errors }) => {
  void errors;
  await page.goto("/ru/order/success?order=00000000-0000-4000-8000-000000000000");
  await expect(page.getByRole("heading", { name: "Заказ не найден" })).toBeVisible();
  await page.goto("/ru/order/success?status=failed");
  await expect(page.getByRole("heading", { name: "Заказ не оформлен" })).toBeVisible();
});

test("избранное: добавление, список, удаление", async ({ page, errors }) => {
  void errors;
  await page.goto("/ru/favorites");
  await expect(page.getByRole("heading", { name: "В избранном пока пусто" })).toBeVisible();
  await page.goto(POLO);
  await page.getByRole("button", { name: /^Добавить в избранное: Поло из трикотажного хлопка/ }).last().click();
  await page.goto("/ru/favorites");
  await expect(page.getByTestId("product-card")).toHaveCount(1);
  await page.getByTestId("product-card").getByRole("button", { name: /^Убрать из избранного/ }).click();
  await expect(page.getByRole("heading", { name: "В избранном пока пусто" })).toBeVisible();
  const stored = await page.evaluate(() => window.localStorage.getItem("skos-favorites"));
  expect(stored).not.toContain("Поло");
});
