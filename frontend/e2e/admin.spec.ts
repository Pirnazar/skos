import { test, expect } from "@playwright/test";

test("home editor chooses actual media and creates a draft hero", async ({
  page,
}) => {
  let created: Record<string, unknown> = {};
  await page.route("**/api/admin/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/me")) return route.fulfill({ json: manager });
    if (path.endsWith("/home-blocks") && route.request().method() === "POST") {
      created = route.request().postDataJSON();
      return route.fulfill({ json: { id: "hero-1", ...created } });
    }
    if (path.endsWith("/media"))
      return route.fulfill({
        json: {
          items: [
            {
              id: "media-1",
              url: "/icon.svg",
              thumbUrl: "/icon.svg",
              alt: "Фото баннера",
              originalFilename: "hero.svg",
            },
          ],
          total: 1,
        },
      });
    return route.fulfill({ json: { items: [], total: 0 } });
  });
  await page.goto("/admin/home-blocks");
  await page
    .getByRole("button", { name: "Добавить блок", exact: true })
    .click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Главный баннер", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Выбрать изображение", exact: true })
    .click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Выбрать Фото баннера", exact: true })
    .click();
  await page
    .getByLabel("Текст кнопки", { exact: true })
    .fill("Смотреть каталог");
  await page.getByLabel("Ссылка кнопки", { exact: true }).fill("/catalog");
  await page
    .getByRole("button", { name: "Сохранить блок", exact: true })
    .click();
  await expect
    .poll(() => created)
    .toMatchObject({
      type: "hero",
      imageId: "media-1",
      isPublished: false,
      settings: { ctaLabel: "Смотреть каталог", linkUrl: "/catalog" },
    });
});

const manager = {
  id: "staff-1",
  email: "manager@example.com",
  firstName: "Иван",
  lastName: "Петров",
  roles: ["catalog_manager"],
  permissions: [
    "dashboard.read",
    "catalog.read",
    "catalog.write",
    "catalog.publish",
    "inventory.read",
    "inventory.write",
    "content.read",
    "content.write",
  ],
};
const product = {
  id: "product-1",
  name: "Рубашка из льна",
  sku: "SK-LINEN",
  slug: "linen",
  categoryId: "category-1",
  categoryName: "Рубашки",
  status: "draft",
  description: "Лёгкая рубашка",
  isNew: true,
  isFeatured: false,
  isBestseller: false,
  prices: [{ currency: "TMT", amount: 35000 }],
  variants: [],
  images: [],
  totalAvailable: 0,
};

test("settings sections save backend values and preserve translations", async ({
  page,
}) => {
  let saved: unknown;
  await page.route("**/api/admin/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/me"))
      return route.fulfill({
        json: {
          ...manager,
          permissions: [
            ...manager.permissions,
            "settings.read",
            "settings.write",
          ],
        },
      });
    if (path.endsWith("/brand")) {
      saved = route.request().postDataJSON();
      return route.fulfill({ json: { key: "brand", value: saved } });
    }
    return route.fulfill({
      json: [
        {
          key: "brand",
          value: {
            name: "SKOS",
            slogan: "Стиль",
            translations: { tk: { name: "SKOS TK" } },
          },
        },
      ],
    });
  });
  await page.goto("/admin/settings");
  const navigation = page.getByRole("navigation", { name: "Разделы настроек" });
  await expect(
    navigation.getByRole("button", { name: "Общие", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  await page.getByLabel("Название", { exact: false }).fill("SKOS Store");
  await page.getByRole("button", { name: "Сохранить", exact: true }).click();
  await expect
    .poll(() => saved)
    .toMatchObject({
      name: "SKOS Store",
      translations: { tk: { name: "SKOS TK" } },
    });
  await expect(
    navigation.getByRole("link", { name: "Доставка" }),
  ).toHaveAttribute("href", "/admin/shipping-methods");
});

test("home editor saves structured blocks, visibility and atomic order", async ({
  page,
}) => {
  let edited: Record<string, unknown> = {};
  let ordered: unknown;
  const items = [
    {
      id: "block-1",
      type: "categories",
      title: "Категории",
      subtitle: "",
      imageId: null,
      settings: {},
      sortOrder: 0,
      isPublished: true,
    },
    {
      id: "block-2",
      type: "text",
      title: "О магазине",
      subtitle: "Описание",
      imageId: null,
      settings: {},
      sortOrder: 1,
      isPublished: true,
    },
  ];
  await page.route("**/api/admin/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/me")) return route.fulfill({ json: manager });
    if (path.endsWith("home-blocks/order")) {
      ordered = route.request().postDataJSON();
      return route.fulfill({ status: 204 });
    }
    if (path.endsWith("home-blocks/block-1")) {
      edited = route.request().postDataJSON();
      return route.fulfill({ json: { ...items[0], ...edited } });
    }
    if (path.endsWith("/home-blocks"))
      return route.fulfill({ json: { items, total: 2 } });
    if (path.endsWith("/categories"))
      return route.fulfill({
        json: [{ id: "category-1", slug: "shirts", name: "Рубашки" }],
      });
    return route.fulfill({ json: { items: [], total: 0 } });
  });
  await page.goto("/admin/home-blocks");
  await page
    .getByLabel("Заголовок", { exact: true })
    .fill("Категории обновлены");
  await page.getByLabel("Рубашки", { exact: true }).check();
  await page.getByLabel("Показывать блок на сайте").uncheck();
  await page
    .getByRole("button", { name: "Сохранить блок", exact: true })
    .click();
  await expect
    .poll(() => edited)
    .toMatchObject({
      title: "Категории обновлены",
      settings: { slugs: ["shirts"] },
      isPublished: false,
    });
  await expect(page.getByRole("status")).toContainText(
    "Черновик блока сохранён",
  );
  await page
    .getByRole("button", { name: "Опустить Категории", exact: true })
    .click();
  await expect.poll(() => ordered).toEqual({ ids: ["block-2", "block-1"] });
  await page.getByRole("button", { name: "Предпросмотр на телефоне" }).click();
  await expect(
    page.getByRole("button", { name: "Предпросмотр на телефоне" }),
  ).toHaveAttribute("aria-pressed", "true");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

test("catalog follows backend list schema, filters and bulk actions on both layouts", async ({
  page,
}) => {
  let bulk: unknown;
  const requests: string[] = [];
  await page.route("**/api/admin/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("/me")) return route.fulfill({ json: manager });
    if (url.pathname.endsWith("/bulk")) {
      bulk = route.request().postDataJSON();
      return route.fulfill({ json: { updated: 1, errors: {} } });
    }
    if (url.pathname.endsWith("/categories"))
      return route.fulfill({ json: [{ id: "category-1", name: "Рубашки" }] });
    requests.push(url.search);
    return route.fulfill({
      json: {
        items: [
          {
            id: product.id,
            name: product.name,
            sku: product.sku,
            status: "published",
            categoryName: product.categoryName,
            price: { currency: "TMT", amount: 39999, compareAtAmount: 45900 },
            totalAvailable: 7,
            variantCount: 2,
            updatedAt: "2026-10-09T00:00:00Z",
            imageUrl: null,
          },
        ],
        total: 1,
        page: 1,
        pageSize: 20,
      },
    });
  });
  await page.goto("/admin/products");
  const layout = page.locator(
    test.info().project.name === "mobile"
      ? ".a-product-cards"
      : ".a-products-table",
  );
  await expect(layout).toContainText("399,99");
  await expect(layout).toContainText("459");
  await page.getByRole("button", { name: "Черновики", exact: true }).click();
  await expect
    .poll(() => requests.some((query) => query.includes("status=draft")))
    .toBe(true);
  await page.getByLabel("Категория товаров").selectOption("category-1");
  await page.getByLabel("Сортировка товаров").selectOption("name");
  await expect
    .poll(() =>
      requests.some(
        (query) =>
          query.includes("category_id=category-1") &&
          query.includes("sort=name"),
      ),
    )
    .toBe(true);
  await layout.getByLabel(`Выбрать ${product.name}`, { exact: true }).check();
  await page.getByLabel("Массовое действие").selectOption("hide");
  await page.getByRole("button", { name: "Применить", exact: true }).click();
  await expect
    .poll(() => bulk)
    .toEqual({ productIds: [product.id], action: "hide" });
  await expect(page.getByRole("status")).toContainText("Обновлено товаров: 1");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

test("CSV import requires successful preview before saving", async ({
  page,
}) => {
  const uploads: string[] = [];
  await page.route("**/api/admin/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/me")) return route.fulfill({ json: manager });
    if (path.endsWith("/import")) {
      const body = route.request().postData() ?? "";
      uploads.push(body);
      return route.fulfill({
        json: {
          dryRun: uploads.length === 1,
          rows: 1,
          productsCreated: 1,
          productsUpdated: 0,
          variantsCreated: 1,
          variantsUpdated: 0,
          errors: [],
        },
      });
    }
    return route.fulfill({
      json: { items: [], total: 0, page: 1, pageSize: 20 },
    });
  });
  await page.goto("/admin/products");
  await page.getByRole("button", { name: "Импорт", exact: true }).click();
  await page.getByLabel("CSV-файл").setInputFiles({
    name: "products.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("sku,name\nSKU-1,Рубашка"),
  });
  await expect(
    page.getByRole("button", { name: "Импортировать", exact: true }),
  ).toBeDisabled();
  await page.getByRole("button", { name: "Проверить файл" }).click();
  await expect(page.getByRole("status")).toContainText("Результат проверки");
  await page
    .getByRole("button", { name: "Импортировать", exact: true })
    .click();
  await expect(page.getByRole("status")).toContainText("Импорт завершён");
  expect(uploads[0]).toMatch(/name="dry_run"\r\n\r\ntrue/);
  expect(uploads[1]).toMatch(/name="dry_run"\r\n\r\nfalse/);
});

test("admin URL stays outside locale routes and requires login", async ({
  page,
}) => {
  await page.route("**/api/admin/me", (route) =>
    route.fulfill({ status: 401, json: { error: { message: "Войдите" } } }),
  );
  await page.goto("/admin");
  await expect(
    page.getByRole("heading", { name: "Вход в панель" }),
  ).toBeVisible();
  await expect(page).toHaveURL(/\/admin$/);
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
    "content",
    /noindex/,
  );
});

test("login, permission-aware navigation and logout", async ({ page }) => {
  let authenticated = false;
  await page.route("**/api/admin/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("auth/login")) {
      authenticated = true;
      return route.fulfill({ json: { status: "authenticated" } });
    }
    if (path.endsWith("auth/logout")) {
      authenticated = false;
      return route.fulfill({ json: { ok: true } });
    }
    if (path.endsWith("/me"))
      return route.fulfill({
        status: authenticated ? 200 : 401,
        json: authenticated ? manager : { error: { message: "Войдите" } },
      });
    return route.fulfill({
      json: path.includes("dashboard")
        ? {
            ordersCount: 0,
            ordersToday: 0,
            paidOrders: 0,
            cancelledOrders: 0,
            revenue: [],
            averageOrderValue: [],
            pendingProcessing: 0,
            requiresAttention: 0,
            lowStock: { total: 0 },
            topProducts: [],
            definitions: {},
          }
        : { items: [], page: 1, pageSize: 20, total: 0 },
    });
  });
  await page.goto("/admin/login");
  await page.getByLabel("Email", { exact: true }).fill(manager.email);
  await page.getByLabel("Пароль", { exact: true }).fill("test-password");
  await page.getByRole("button", { name: "Продолжить" }).click();
  await expect(
    page.getByRole("heading", { name: "Главная", exact: true }),
  ).toBeVisible();
  if (test.info().project.name === "mobile")
    await page.getByRole("button", { name: "Открыть меню" }).click();
  await expect(
    page
      .getByRole("navigation")
      .getByRole("link", { name: "Все товары", exact: true }),
  ).toBeVisible();
  await expect(
    page
      .getByRole("navigation")
      .getByRole("link", { name: "Сотрудники", exact: true }),
  ).toHaveCount(0);
  if (test.info().project.name === "mobile")
    await page
      .getByRole("button", { name: "Закрыть меню", exact: true })
      .last()
      .click();
  await page.getByRole("button", { name: "Выйти", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Вход в панель" }),
  ).toBeVisible();
});

test("product edits use backend schema and cents", async ({ page }) => {
  let saved: Record<string, unknown> = {};
  let prices: unknown;
  await page.route("**/api/admin/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/me")) return route.fulfill({ json: manager });
    if (path.endsWith("/prices")) {
      prices = route.request().postDataJSON();
      return route.fulfill({ json: product });
    }
    if (path.endsWith("products/product-1")) {
      if (route.request().method() === "PATCH")
        saved = route.request().postDataJSON();
      return route.fulfill({ json: { ...product, ...saved } });
    }
    return route.fulfill({
      json: path.endsWith("/categories")
        ? [{ id: "category-1", name: "Рубашки" }]
        : { items: [], total: 0, page: 1, pageSize: 200 },
    });
  });
  await page.goto("/admin/products/product-1");
  await page
    .getByLabel("Название", { exact: false })
    .fill("Рубашка обновлённая");
  await page.getByRole("button", { name: "Сохранить товар" }).click();
  await expect.poll(() => saved.name).toBe("Рубашка обновлённая");
  expect(saved.categoryId).toBe("category-1");
  expect(saved.isNew).toBe(true);
  await page.getByRole("button", { name: "Изменить цены" }).click();
  await page.getByLabel("Цена, TMT", { exact: true }).fill("399.99");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Сохранить", exact: true })
    .click();
  await expect
    .poll(() => prices)
    .toEqual([{ currency: "TMT", amount: 39999, compareAtAmount: null }]);
});

test("warehouse adjustment sends a batch with reason", async ({ page }) => {
  let payload: unknown;
  await page.route("**/api/admin/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/me")) return route.fulfill({ json: manager });
    if (path.endsWith("/adjustments")) {
      payload = route.request().postDataJSON();
      return route.fulfill({ json: [] });
    }
    if (path.endsWith("/warehouses"))
      return route.fulfill({
        json: { items: [{ id: "warehouse-2", code: "secondary" }], total: 1 },
      });
    return route.fulfill({
      json: {
        items: [
          {
            variantId: "variant-1",
            warehouseCode: "secondary",
            productName: "Рубашка",
            sku: "SK-001",
            color: "Белый",
            size: "M",
            onHand: 5,
            reserved: 2,
            available: 3,
          },
        ],
        page: 1,
        pageSize: 20,
        total: 1,
      },
    });
  });
  await page.goto("/admin/inventory");
  await page
    .getByRole("button", { name: "Корректировка", exact: true })
    .click();
  await page.getByLabel("Фактический остаток").fill("8");
  await page.getByLabel("Комментарий").fill("Инвентаризация склада");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Сохранить", exact: true })
    .click();
  await expect
    .poll(() => payload)
    .toEqual({
      adjustments: [
        {
          variantId: "variant-1",
          warehouseId: "warehouse-2",
          onHand: 8,
          reason: "inventory_count",
          comment: "Инвентаризация склада",
        },
      ],
    });
});

test("server errors allow retry and forbidden sections hide data", async ({
  page,
}) => {
  let fail = true;
  await page.route("**/api/admin/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/me")) return route.fulfill({ json: manager });
    return route.fulfill({
      status: fail ? 502 : 200,
      json: fail
        ? { error: { message: "Backend недоступен" } }
        : { items: [], page: 1, pageSize: 20, total: 0 },
    });
  });
  await page.goto("/admin/products");
  await expect(
    page.getByRole("alert").filter({ hasText: "Backend недоступен" }),
  ).toBeVisible();
  fail = false;
  await page.getByRole("button", { name: "Повторить" }).click();
  await expect(page.getByText("Товары не найдены")).toBeVisible();
  await page.goto("/admin/staff");
  await expect(
    page.getByRole("heading", { name: "Нет доступа к разделу" }),
  ).toBeVisible();
});

test("password login opens the panel without a second factor", async ({
  page,
}) => {
  let authenticated = false;
  await page.route("**/api/admin/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/me"))
      return route.fulfill({
        status: authenticated ? 200 : 401,
        json: authenticated ? manager : { error: { message: "Войдите" } },
      });
    if (path.endsWith("auth/login")) {
      authenticated = true;
      return route.fulfill({ json: { status: "authenticated" } });
    }
    return route.fulfill({ json: { items: [], total: 0 } });
  });
  await page.goto("/admin/products");
  await page.getByLabel("Email", { exact: true }).fill(manager.email);
  await page.getByLabel("Пароль", { exact: true }).fill("test-password");
  await page.getByRole("button", { name: "Продолжить" }).click();
  await expect(
    page.getByRole("heading", { name: "Все товары", exact: true }),
  ).toBeVisible();
  expect(await page.evaluate(() => localStorage.length)).toBe(0);
});
