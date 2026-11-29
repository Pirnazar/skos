export type Field = {
  key: string;
  label: string;
  type?:
    | "text"
    | "textarea"
    | "number"
    | "money"
    | "checkbox"
    | "select"
    | "json"
    | "password"
    | "email";
  required?: boolean;
  options?: string[];
  initial?: unknown;
  createOnly?: boolean;
  min?: number;
  help?: string;
};
export type Resource = {
  label: string;
  group: string;
  permission: string;
  write?: string;
  columns: [string, string][];
  fields?: Field[];
  paginated?: boolean;
  search?: boolean;
  statuses?: string[];
  deletable?: boolean;
};
const name: Field = { key: "name", label: "Название", required: true };
const description: Field = {
  key: "description",
  label: "Описание",
  type: "textarea",
};
const slug: Field = {
  key: "slug",
  label: "Адрес (slug)",
  help: "Латинские буквы, цифры и дефис",
};
const published: Field = {
  key: "isPublished",
  label: "Опубликовано",
  type: "checkbox",
  initial: true,
};
const sort: Field = {
  key: "sortOrder",
  label: "Порядок",
  type: "number",
  initial: 0,
};
const code: Field = {
  key: "code",
  label: "Код",
  required: true,
  createOnly: true,
};
const title: Field = { key: "title", label: "Заголовок", required: true };
const active: Field = {
  key: "isEnabled",
  label: "Включено",
  type: "checkbox",
  initial: true,
};
const market: Field = {
  key: "market",
  label: "Рынок",
  type: "select",
  options: ["TM", "RU"],
  required: true,
  createOnly: true,
};
export const resources: Record<string, Resource> = {
  dashboard: {
    label: "Главная",
    group: "Обзор",
    permission: "dashboard.read",
    columns: [],
  },
  analytics: {
    label: "Аналитика",
    group: "Обзор",
    permission: "analytics.read",
    columns: [],
  },
  payments: {
    label: "Платежи",
    group: "Финансы",
    permission: "payments.read",
    paginated: true,
    columns: [
      ["provider", "Провайдер"],
      ["providerPaymentId", "Транзакция"],
      ["amount", "Сумма"],
      ["currency", "Валюта"],
      ["status", "Статус"],
      ["createdAt", "Дата"],
    ],
  },
  refunds: {
    label: "Возвраты средств",
    group: "Финансы",
    permission: "payments.read",
    paginated: true,
    columns: [
      ["provider", "Провайдер"],
      ["amount", "Сумма"],
      ["currency", "Валюта"],
      ["status", "Статус"],
      ["reason", "Причина"],
      ["createdAt", "Дата"],
    ],
  },
  orders: {
    label: "Заказы",
    group: "Продажи",
    permission: "orders.read",
    write: "orders.write",
    paginated: true,
    search: true,
    statuses: [
      "pending_confirmation",
      "awaiting_payment",
      "paid",
      "processing",
      "packed",
      "shipped",
      "delivered",
      "completed",
      "cancelled",
    ],
    columns: [
      ["number", "Заказ"],
      ["customerName", "Покупатель"],
      ["status", "Статус"],
      ["paymentStatus", "Оплата"],
      ["total", "Сумма"],
      ["createdAt", "Создан"],
    ],
  },
  returns: {
    label: "Возвраты",
    group: "Продажи",
    permission: "returns.read",
    write: "returns.manage",
    paginated: true,
    statuses: ["requested", "approved", "rejected", "received", "refunded"],
    columns: [
      ["number", "Возврат"],
      ["orderNumber", "Заказ"],
      ["status", "Статус"],
      ["reason", "Причина"],
      ["refundAmount", "Сумма"],
      ["createdAt", "Создан"],
    ],
  },
  customers: {
    label: "Клиенты",
    group: "Продажи",
    permission: "customers.read",
    write: "customers.manage",
    paginated: true,
    search: true,
    columns: [
      ["name", "Покупатель"],
      ["email", "Email"],
      ["phone", "Телефон"],
      ["status", "Статус"],
      ["ordersCount", "Заказы"],
      ["createdAt", "Регистрация"],
    ],
  },
  products: {
    label: "Все товары",
    group: "Каталог",
    permission: "catalog.read",
    write: "catalog.write",
    paginated: true,
    search: true,
    statuses: ["draft", "published", "hidden", "archived"],
    columns: [
      ["name", "Товар"],
      ["sku", "Артикул"],
      ["categoryName", "Категория"],
      ["status", "Статус"],
      ["price", "Цена"],
      ["totalAvailable", "Доступно"],
    ],
  },
  categories: {
    label: "Категории",
    group: "Каталог",
    permission: "catalog.read",
    write: "catalog.write",
    deletable: true,
    columns: [
      ["name", "Название"],
      ["slug", "Адрес"],
      ["isPublished", "Публикация"],
      ["sortOrder", "Порядок"],
    ],
    fields: [
      name,
      slug,
      description,
      { key: "parentId", label: "Родительская категория (ID)" },
      published,
      sort,
    ],
  },
  collections: {
    label: "Коллекции",
    group: "Каталог",
    permission: "catalog.read",
    write: "catalog.write",
    deletable: true,
    columns: [
      ["name", "Название"],
      ["slug", "Адрес"],
      ["isPublished", "Публикация"],
      ["isFeatured", "На главной"],
    ],
    fields: [
      name,
      slug,
      description,
      published,
      { key: "isFeatured", label: "На главной", type: "checkbox" },
      sort,
    ],
  },
  colors: {
    label: "Цвета",
    group: "Каталог",
    permission: "catalog.read",
    write: "catalog.write",
    paginated: true,
    deletable: true,
    columns: [
      ["name", "Название"],
      ["code", "Код"],
      ["hex", "Цвет"],
      ["skuCode", "Код артикула"],
    ],
    fields: [
      name,
      code,
      { key: "hex", label: "Цвет HEX", required: true, initial: "#24392F" },
      {
        key: "skuCode",
        label: "Код артикула",
        required: true,
        help: "Заглавные латинские буквы и цифры",
      },
      sort,
    ],
  },
  sizes: {
    label: "Размеры",
    group: "Каталог",
    permission: "catalog.read",
    write: "catalog.write",
    paginated: true,
    deletable: true,
    columns: [
      ["label", "Размер"],
      ["code", "Код"],
      ["group", "Группа"],
      ["sortOrder", "Порядок"],
    ],
    fields: [
      code,
      { key: "label", label: "Размер", required: true },
      {
        key: "group",
        label: "Группа",
        type: "select",
        options: ["top", "suit", "jeans", "belt", "one", "shoes"],
      },
      sort,
    ],
  },
  materials: {
    label: "Материалы",
    group: "Каталог",
    permission: "catalog.read",
    write: "catalog.write",
    paginated: true,
    deletable: true,
    columns: [
      ["name", "Название"],
      ["code", "Код"],
    ],
    fields: [name, code],
  },
  "product-types": {
    label: "Типы товаров",
    group: "Каталог",
    permission: "catalog.read",
    write: "catalog.write",
    paginated: true,
    deletable: true,
    columns: [
      ["name", "Название"],
      ["code", "Код"],
    ],
    fields: [name, code],
  },
  inventory: {
    label: "Остатки",
    group: "Каталог",
    permission: "inventory.read",
    write: "inventory.write",
    paginated: true,
    search: true,
    columns: [
      ["productName", "Товар"],
      ["sku", "SKU"],
      ["color", "Цвет"],
      ["size", "Размер"],
      ["warehouseCode", "Склад"],
      ["onHand", "На складе"],
      ["reserved", "Резерв"],
      ["available", "Доступно"],
    ],
  },
  "inventory/movements": {
    label: "Движения склада",
    group: "Каталог",
    permission: "inventory.read",
    paginated: true,
    columns: [
      ["sku", "SKU"],
      ["deltaOnHand", "Изменение"],
      ["onHandAfter", "После"],
      ["reason", "Причина"],
      ["comment", "Комментарий"],
      ["createdAt", "Дата"],
    ],
  },
  promotions: {
    label: "Промокоды",
    group: "Маркетинг",
    permission: "promotions.read",
    write: "promotions.write",
    paginated: true,
    search: true,
    columns: [
      ["code", "Код"],
      ["name", "Название"],
      ["value", "Скидка"],
      ["kind", "Тип"],
      ["usageCount", "Использовано"],
      ["isActive", "Активен"],
    ],
    fields: [
      name,
      { ...code, required: true },
      description,
      {
        key: "kind",
        label: "Тип скидки",
        type: "select",
        options: ["percent", "fixed"],
        createOnly: true,
      },
      {
        key: "value",
        label: "Скидка",
        type: "number",
        required: true,
        min: 1,
        createOnly: true,
        help: "Процент 1–100; для фиксированной скидки — сумма в копейках / тенге",
      },
      {
        key: "currency",
        label: "Валюта",
        type: "select",
        options: ["RUB"],
        createOnly: true,
      },
      {
        key: "usageLimit",
        label: "Лимит использований",
        type: "number",
        min: 1,
      },
      { key: "isActive", label: "Активен", type: "checkbox", initial: true },
    ],
  },
  banners: {
    label: "Баннеры",
    group: "Маркетинг",
    permission: "content.read",
    write: "content.write",
    paginated: true,
    deletable: true,
    columns: [
      ["title", "Заголовок"],
      ["placement", "Расположение"],
      ["isPublished", "Публикация"],
      ["sortOrder", "Порядок"],
    ],
    fields: [
      title,
      {
        key: "placement",
        label: "Расположение",
        required: true,
        initial: "home",
      },
      { key: "subtitle", label: "Подзаголовок" },
      { key: "imageId", label: "ID изображения из медиатеки" },
      { key: "ctaLabel", label: "Текст кнопки" },
      { key: "linkUrl", label: "Ссылка" },
      { ...published, initial: false },
      sort,
    ],
  },
  "home-blocks": {
    label: "Главная страница",
    group: "Контент",
    permission: "content.read",
    write: "content.write",
    paginated: true,
    deletable: true,
    columns: [
      ["title", "Заголовок"],
      ["type", "Тип блока"],
      ["isPublished", "Публикация"],
      ["sortOrder", "Порядок"],
    ],
    fields: [
      title,
      {
        key: "type",
        label: "Тип",
        type: "select",
        options: [
          "hero",
          "categories",
          "product_carousel",
          "featured_collection",
          "promo",
          "about",
          "text",
        ],
      },
      { key: "subtitle", label: "Подзаголовок", type: "textarea" },
      { key: "imageId", label: "ID изображения" },
      {
        key: "settings",
        label: "Параметры блока (JSON)",
        type: "json",
        initial: {},
        help: 'Карусель: {"source":"new","limit":8}',
      },
      published,
      sort,
    ],
  },
  pages: {
    label: "Страницы",
    group: "Контент",
    permission: "content.read",
    write: "content.write",
    paginated: true,
    deletable: true,
    columns: [
      ["title", "Заголовок"],
      ["slug", "Адрес"],
      ["status", "Статус"],
      ["updatedAt", "Обновлено"],
    ],
    fields: [
      title,
      { ...slug, required: true },
      { key: "intro", label: "Вступление", type: "textarea" },
      {
        key: "sections",
        label: "Разделы (JSON)",
        type: "json",
        initial: [],
        help: '[{"heading":"Заголовок","paragraphs":["Текст"]}]',
      },
      {
        key: "status",
        label: "Статус",
        type: "select",
        options: ["draft", "placeholder", "published"],
      },
      { key: "seoTitle", label: "SEO заголовок" },
      { key: "seoDescription", label: "SEO описание", type: "textarea" },
    ],
  },
  faq: {
    label: "Вопросы и ответы",
    group: "Контент",
    permission: "content.read",
    write: "content.write",
    paginated: true,
    deletable: true,
    columns: [
      ["question", "Вопрос"],
      ["group", "Группа"],
      ["isPublished", "Публикация"],
    ],
    fields: [
      { key: "question", label: "Вопрос", required: true },
      { key: "answer", label: "Ответ", type: "textarea", required: true },
      { key: "group", label: "Группа", initial: "general" },
      published,
      sort,
    ],
  },
  media: {
    label: "Медиафайлы",
    group: "Контент",
    permission: "content.read",
    write: "media.write",
    paginated: true,
    columns: [
      ["originalFilename", "Файл"],
      ["alt", "Описание"],
      ["width", "Ширина"],
      ["height", "Высота"],
      ["createdAt", "Загружен"],
    ],
  },
  "shipping-methods": {
    label: "Доставка",
    group: "Логистика",
    permission: "settings.read",
    write: "shipping.manage",
    paginated: true,
    deletable: true,
    columns: [
      ["title", "Способ"],
      ["market", "Рынок"],
      ["provider", "Провайдер"],
      ["isEnabled", "Включён"],
    ],
    fields: [
      title,
      code,
      market,
      {
        key: "provider",
        label: "Провайдер",
        type: "select",
        options: ["manual", "pickup", "cdek", "russian_post", "boxberry"],
      },
      description,
      {
        key: "priceAmount",
        label: "Стоимость доставки",
        type: "money",
        min: 0,
      },
      { key: "freeFromAmount", label: "Бесплатно от", type: "money", min: 0 },
      {
        key: "requiresAddress",
        label: "Требуется адрес",
        type: "checkbox",
        initial: true,
      },
      active,
      sort,
    ],
  },
  "payment-methods": {
    label: "Способы оплаты",
    group: "Управление",
    permission: "settings.read",
    write: "payment_settings.manage",
    paginated: true,
    deletable: true,
    columns: [
      ["title", "Способ"],
      ["market", "Рынок"],
      ["provider", "Провайдер"],
      ["isEnabled", "Включён"],
    ],
    fields: [
      title,
      code,
      market,
      {
        key: "kind",
        label: "Тип",
        type: "select",
        options: ["cash_on_delivery", "card_on_delivery", "online"],
        createOnly: true,
      },
      {
        key: "provider",
        label: "Провайдер",
        type: "select",
        options: ["offline", "yookassa", "tbank", "mock"],
      },
      description,
      active,
      sort,
    ],
  },
  staff: {
    label: "Сотрудники",
    group: "Управление",
    permission: "staff.read",
    write: "staff.manage",
    columns: [
      ["email", "Email"],
      ["firstName", "Имя"],
      ["lastName", "Фамилия"],
      ["roles", "Роли"],
      ["status", "Статус"],
    ],
    fields: [
      {
        key: "email",
        label: "Email",
        type: "email",
        required: true,
        createOnly: true,
      },
      {
        key: "password",
        label: "Пароль",
        type: "password",
        required: true,
        createOnly: true,
        help: "От 8 символов, буквы и цифры",
      },
      { key: "firstName", label: "Имя" },
      { key: "lastName", label: "Фамилия" },
      {
        key: "roles",
        label: "Роли через запятую",
        required: true,
        initial: "catalog_manager",
        help: "super_admin, admin, catalog_manager, order_manager, warehouse_manager, support",
      },
      {
        key: "status",
        label: "Статус",
        type: "select",
        options: ["active", "blocked"],
      },
    ],
  },
  roles: {
    label: "Роли и права",
    group: "Управление",
    permission: "staff.read",
    columns: [
      ["name", "Роль"],
      ["description", "Описание"],
      ["permissions", "Права"],
    ],
  },
  integrations: {
    label: "Интеграции",
    group: "Управление",
    permission: "settings.read",
    columns: [],
  },
  "audit-logs": {
    label: "История действий",
    group: "Управление",
    permission: "audit.read",
    paginated: true,
    columns: [
      ["createdAt", "Дата"],
      ["actorEmail", "Сотрудник"],
      ["action", "Действие"],
      ["entityType", "Объект"],
      ["result", "Результат"],
    ],
  },
  "virtual-wardrobe": {
    label: "Примерочная",
    group: "Маркетинг",
    permission: "settings.read",
    write: "settings.write",
    columns: [],
  },
  settings: {
    label: "Настройки",
    group: "Управление",
    permission: "settings.read",
    write: "settings.write",
    columns: [],
  },
  compliance: {
    label: "Готовность магазина",
    group: "Управление",
    permission: "compliance.read",
    columns: [],
  },
};
export const settingFields: Record<string, Field[]> = {
  brand: [
    name,
    { key: "slogan", label: "Слоган" },
    { key: "logoUrl", label: "URL логотипа" },
    { key: "logoInverseUrl", label: "URL светлого логотипа" },
  ],
  contacts: [
    { key: "phone", label: "Телефон" },
    { key: "email", label: "Email", type: "email" },
    { key: "hours", label: "Часы работы" },
    { key: "address", label: "Адрес", type: "textarea" },
  ],
  seo: [
    { key: "defaultTitle", label: "Заголовок по умолчанию", required: true },
    { key: "titleTemplate", label: "Шаблон", initial: "%s | SKOS" },
    {
      key: "defaultDescription",
      label: "Описание",
      type: "textarea",
      required: true,
    },
    { key: "ogImageUrl", label: "URL изображения Open Graph" },
  ],
  checkout: [
    {
      key: "guestCheckoutEnabled",
      label: "Разрешить заказ без регистрации",
      type: "checkbox",
      initial: true,
    },
  ],
  returns_policy: [
    {
      key: "windowDays",
      label: "Срок возврата (дней)",
      type: "number",
      initial: 7,
      min: 0,
    },
    {
      key: "requiresLegalReview",
      label: "Требует проверки",
      type: "checkbox",
      initial: true,
    },
    { key: "note", label: "Примечание", type: "textarea" },
  ],
};
export const settingLabels: Record<string, string> = {
  brand: "Общие",
  contacts: "Контакты",
  seo: "SEO",
  checkout: "Оформление заказа",
  returns_policy: "Возвраты",
};
