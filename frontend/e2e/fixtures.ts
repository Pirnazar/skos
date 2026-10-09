import { test as base, expect, type Page } from "@playwright/test";

/**
 * Общая фикстура: каждая страница собирает ошибки консоли и runtime-исключения.
 * Тест падает при hydration mismatch, необработанных исключениях и ошибках React.
 */
export const test = base.extend<{ errors: string[] }>({
  errors: async ({ page }, use) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
    page.on("console", (message) => {
      if (message.type() !== "error") return;
      const text = message.text();
      // Ожидаемые ответы API в негативных сценариях не считаются ошибками приложения.
      if (/Failed to load resource: the server responded with a status of (409|422|429)/.test(text)) return;
      errors.push(`console: ${text}`);
    });
    await use(errors);
    expect(errors, "Ошибки в консоли / runtime").toEqual([]);
  },
});

export { expect };

export function headerCart(page: Page) {
  return page.locator('[data-testid="header-cart"]:visible');
}

export async function clearStorage(page: Page) {
  await page.goto("/ru");
  await page.evaluate(() => window.localStorage.clear());
}
