# SKOS — предварительный REST API Contract (v1, черновик)

> **Статус:** предварительный контракт для согласования с командой backend. Backend ещё **не существует**.
> Frontend уже работает по этому контракту в mock-режиме: mock-бэкенд (`frontend/src/infrastructure/mock/mock-backend.ts`)
> возвращает ровно эти DTO, и они проходят через те же Zod-схемы (`frontend/src/infrastructure/api/dto/schemas.ts`)
> и мапперы, что и ответы настоящего API. Схемы Zod — исполняемый источник истины для этого документа.

## 1. Общие правила

| Тема | Правило |
|---|---|
| Базовый URL | `BACKEND_API_BASE_URL`, например `https://api.skos.example/api/v1` |
| Формат | JSON, UTF-8, `camelCase` в телах, `snake_case` в query-параметрах |
| Язык | `?locale=ru\|tk` + заголовок `Accept-Language`. Backend отдаёт **уже переведённые** строки |
| Рынок | `?market=TM\|RU` + заголовок `X-Market`. Определяет валюту, способы доставки и оплаты |
| Деньги | `{ "amount": 35000, "currency": "TMT" }` — **целые минорные единицы** (1 TMT = 100). Float запрещён |
| Цена неизвестна | `price: null`. Frontend покажет «Цена уточняется» и не даст купить. **Никакой конвертации валют** |
| Идентификаторы | Непрозрачные строки (`id`), человекочитаемые `slug` для URL. ID варианта уникален глобально |
| Время | ISO 8601 в UTC: `2026-09-20T09:00:00Z` |
| Сервисный ключ | `X-Storefront-Key` (опционально) — передаётся только с сервера Next.js (BFF) |
| Авторизация (будущее) | `Authorization: Bearer <token>` — только для `/me/*`, токен хранится на сервере (httpOnly cookie → BFF) |
| Кэширование | Каталожные GET можно кэшировать (frontend кэширует 60 с). Корзина/checkout/заказы — `no-store` |

### 1.1. Формат ошибок

Все ошибки (4xx/5xx) возвращают единое тело:

```json
{
  "error": {
    "code": "validation_failed",
    "message": "Человекочитаемое описание для логов",
    "fieldErrors": { "email": ["email"], "phone": ["phone"] },
    "details": {}
  }
}
```

| HTTP | `code` (пример) | Когда | Поведение frontend |
|---|---|---|---|
| 400 | `invalid_json`, `idempotency_key_required` | Некорректный запрос | Ошибка формы |
| 401 | `unauthorized` | Нет/истёк токен (`/me/*`) | Экран входа (в будущем) |
| 403 | `forbidden` | Нет прав | Сообщение об ошибке |
| 404 | `not_found` | Сущность не найдена | Страница 404 / `null` |
| 409 | `cart_changed` | Изменились остатки/цены при оформлении; `details` = актуальный `CartValidation` | «Изменилось наличие, проверьте корзину» |
| 422 | `validation_failed` | Ошибки полей. `fieldErrors[field]` = **коды** (см. §5.4) | Подсветка полей |
| 429 | `rate_limited` | Лимит запросов. Заголовок `Retry-After` (сек) | «Слишком много попыток» |
| 5xx | `internal` | Сбой | Повтор для GET (1 раз), сообщение для POST |
| 501 | `not_implemented` | Функция не поддерживается | «Функция пока недоступна» |

## 2. Общие DTO

```ts
Money        = { amount: int, currency: "TMT" | "RUB" }
Image        = { url: string, alt: string, width: int, height: int, isDemo?: boolean }
Color        = { id: string, name: string, hex: "#RRGGBB" }
Size         = { id: string, label: string, group?: "top" | "suit" | "jeans" | "belt" | "one" }
CategoryRef  = { id: string, slug: string, name: string }
Variant      = {
  id: string,            // уникальный ID варианта (цвет × размер) — ключ позиции корзины
  sku: string,
  colorId: string,
  sizeId: string,
  price: Money | null,   // цена в валюте рынка или null
  compareAtPrice: Money | null, // «старая цена» — только если реально есть
  available: int         // доступный к заказу остаток, ≥ 0
}
ProductSummary = {
  id, slug, name, category: CategoryRef,
  images: Image[],       // для списков достаточно 2 (основное + hover)
  colors: Color[], sizes: Size[], variants: Variant[],
  isNew: boolean, tone?: string | null   // нейтральный фон под фото
}
Product = ProductSummary & {
  sku: string, description: string,
  type: { id, name }, material: { id, name },
  composition: string | null, care: string | null,
  specs: { label: string, value: string }[],
  sizeChart: { columns: string[], rows: { sizeId: string, values: string[] }[], note: string | null } | null,
  createdAt: string
}
```

Правило вариантов: **каждая пара цвет × размер = отдельный вариант** со своим `id`, `sku` и `available`.
Отсутствие пары в `variants` = такого сочетания не существует. `available: 0` = вариант есть, но закончился.
Цена «от», статус наличия и быстрый выбор размера frontend вычисляет из `variants` сам.

## 3. Каталог

### `GET /storefront/categories`
Ответ: `Category[]`
```json
[{ "id": "shirts", "slug": "shirts", "name": "Рубашки", "productCount": 3,
   "image": { "url": "https://cdn/…/shirts.jpg", "alt": "Рубашки", "isDemo": false }, "tone": "#DFE2DA" }]
```

### `GET /storefront/products`
Query-параметры (все необязательны):

| Параметр | Пример | Описание |
|---|---|---|
| `q` | `льняная рубашка` | Поиск по названию, типу, категории, материалу, цвету, описанию |
| `category` | `shirts,polo` | Слаги категорий через запятую (OR) |
| `size` | `M,L` | ID размеров (OR). Учитываются только варианты **в наличии** |
| `color` | `green` | ID цветов (OR). Цвет и размер проверяются **на одном варианте** |
| `material` | `linen` | ID материалов |
| `price_min`, `price_max` | `30000` | В **минорных** единицах валюты рынка; товары без цены исключаются |
| `in_stock` | `true` | Только товары с вариантами в наличии |
| `new` | `true` | Только новинки |
| `collection` | `recommended` | Курируемая подборка |
| `ids` | `p01,p02` | Выборка по ID (избранное); порядок не важен |
| `sort` | `popular` \| `new` \| `price_asc` \| `price_desc` | По умолчанию `popular`; товары без цены — в конце |
| `page`, `page_size` | `1`, `24` | Пагинация с 1; `page_size ≤ 96` |

Ответ:
```json
{
  "items": [ProductSummary],
  "page": 1, "pageSize": 24, "total": 16,
  "facets": {
    "categories": [{ "value": "shirts", "label": "Рубашки", "count": 3 }],
    "sizes":      [{ "value": "M", "label": "M", "count": 9, "group": "top" }],
    "colors":     [{ "value": "green", "label": "Тёмно-зелёный", "count": 4, "hex": "#24392F" }],
    "materials":  [{ "value": "linen", "label": "Лён", "count": 1 }],
    "price": { "min": { "amount": 18000, "currency": "TMT" }, "max": { "amount": 249000, "currency": "TMT" } }
  }
}
```
Фасеты: счётчик каждой группы считается **с учётом всех остальных фильтров, кроме своего**.
Выбранные значения возвращаются даже при `count: 0`. Эталонная реализация — `frontend/src/infrastructure/mock/catalog-engine.ts`.

> «Показать ещё»: frontend хранит в URL номер загруженной страницы и запрашивает `page=1&page_size=page×12`
> (см. `frontend/src/infrastructure/pagination.ts`), чтобы восстановить выдачу после перезагрузки одним запросом.

### `GET /storefront/products/{slug}`
Ответ: `Product`. `404` — товар не найден / снят с продажи.

### `GET /storefront/products/{id}/related?limit=4`
Ответ: `ProductSummary[]` — похожие товары (сначала из той же категории).

### `GET /storefront/search/suggestions?q=…`
```json
{ "query": "рубашка", "total": 3,
  "products": [ProductSummary], "categories": [{ "slug": "shirts", "name": "Рубашки", "count": 3 }] }
```

## 4. Корзина

Корзина гостя хранится на клиенте (только `variantId` + `quantity`). Перед показом корзины и перед оформлением
frontend **повторно валидирует** её.

### `POST /storefront/cart/validate`
Запрос: `{ "lines": [{ "variantId": "p01-ecru-M", "quantity": 2 }] }` (дубликаты variantId backend суммирует)

Ответ `CartValidation`:
```json
{
  "lines": [{
    "variantId": "p01-ecru-M", "productId": "p01",
    "requestedQuantity": 4, "quantity": 3, "available": 3,
    "status": "quantity_adjusted",
    "product": { "slug": "…", "name": "…", "sku": "SK-P01-ECR-M", "image": Image | null, "tone": "#E6E0D3",
                 "colorName": "Экрю", "sizeLabel": "M" },
    "unitPrice": Money | null, "lineTotal": Money | null,
    "alternatives": [{ "variantId": "p01-ecru-L", "sizeId": "L", "sizeLabel": "L", "available": 3 }]
  }],
  "subtotal": Money | null, "itemCount": 3, "isCheckoutReady": false, "validatedAt": "2026-10-09T10:00:00Z"
}
```
`status`: `ok` | `quantity_adjusted` (количество уменьшено до остатка) | `out_of_stock` | `price_unavailable` | `not_found`.
`isCheckoutReady = true` только если все строки `ok`. `alternatives` — другие размеры того же цвета (смена размера в корзине).

## 5. Оформление заказа

### `GET /storefront/shipping-methods`
```json
[{ "id": "courier", "title": "Курьерская доставка", "description": "…", "requiresAddress": true,
   "price": null, "isAvailable": true, "unavailableReason": null }]
```
`price: null` — стоимость рассчитывается магазином; `isAvailable: false` — способ показывается неактивным.

### `GET /storefront/payment-methods`
```json
[{ "id": "online", "kind": "online", "title": "Онлайн-оплата картой", "description": "…",
   "isAvailable": false, "unavailableReason": "Платёжный сервис не подключён" }]
```
`kind`: `cash_on_delivery` | `card_on_delivery` | `online`.

### `POST /storefront/checkout/preview` (PreviewCheckout)
Запрос: `{ "lines": [...], "shippingMethodId": "courier" | null, "region": "ag" | null }`
Ответ: `{ "cart": CartValidation, "subtotal": Money|null, "shipping": Money|null, "shippingIsFinal": boolean, "total": Money|null }`

### `POST /storefront/orders` (SubmitOrder)
Заголовок **`Idempotency-Key: <uuid>`** обязателен: повтор с тем же ключом возвращает тот же заказ.

Запрос (`CheckoutDraft`):
```json
{
  "lines": [{ "variantId": "p03-green-M", "quantity": 1 }],
  "contact": { "firstName": "…", "lastName": "…", "phone": "+99365123456", "email": "name@example.com" },
  "address": { "country": "TM", "region": "ag", "city": "…", "addressLine": "…", "postalCode": "" },
  "shippingMethodId": "courier",
  "paymentMethodId": "cash",
  "comment": "",
  "consents": { "personalData": true, "terms": true, "marketing": false }
}
```
Телефон приходит в E.164. Для способа без адреса `city`/`addressLine`/`postalCode` пустые.

Ответ `201` — `Order`:
```json
{
  "id": "uuid", "number": "SK-000123", "status": "pending_confirmation", "isDemo": false, "market": "TM",
  "createdAt": "…",
  "items": [{ "variantId": "…", "productId": "…", "slug": "…", "name": "…", "sku": "…", "colorName": "…",
              "sizeLabel": "…", "quantity": 1, "unitPrice": Money, "lineTotal": Money, "imageUrl": "…" }],
  "subtotal": Money, "shipping": Money | null, "total": Money,
  "shippingMethodTitle": "…", "paymentMethodTitle": "…",
  "recipient": { "name": "…", "phone": "…", "email": "…", "addressSummary": "…" }
}
```
`status`: `pending_confirmation` | `confirmed` | `cancelled` | `failed`.
Ошибки: `409 cart_changed` (с актуальной валидацией в `details`), `422 validation_failed`, `429`.

Для онлайн-оплаты в будущем ответ дополнится `payment: { "redirectUrl": "…" }` — сейчас не реализуется.

#### 5.4. Коды ошибок полей (`fieldErrors`)
`firstName`, `lastName`, `nameTooLong`, `phone`, `email`, `emailRequired`, `region`, `city`, `address`,
`postalCode`, `shipping`, `payment`, `consentPersonalData`, `consentTerms`, `comment`, `required`.
Ключи `fieldErrors` — имена полей формы: `firstName`, `lastName`, `phone`, `email`, `region`, `city`,
`addressLine`, `postalCode`, `comment`, `shippingMethodId`, `paymentMethodId`, `consentPersonalData`, `consentTerms`.

### `GET /storefront/orders/{id}` (FetchOrder)
Ответ: `Order`. **Требование безопасности:** гостевой заказ должен отдаваться только при предъявлении
токена доступа, выданного в ответе SubmitOrder (например, `X-Order-Token`), — frontend сохранит его в httpOnly cookie.
Сейчас BFF дополнительно проверяет httpOnly cookie `skos-order` с ID заказа.

## 6. Личный кабинет (будущее, требует авторизации)

| Метод | Ответ |
|---|---|
| `GET /me` | `{ id, firstName, lastName, email, phone, marketingConsent }` |
| `GET /me/orders` | `[{ id, number, status, createdAt, total: Money, itemCount }]` |
| `GET /me/orders/{id}` | `Order` |
| `GET /me/addresses` | `[{ id, label, country, region, city, addressLine, postalCode, isDefault }]` |

Регистрация/вход (`POST /auth/*`), синхронизация корзины и избранного с аккаунтом — предмет отдельного согласования.
Предложение: при входе frontend отправляет локальные `variantId`/`productId`, backend объединяет со списками аккаунта.

## 7. Справочники, ожидаемые от backend

- Регионы по рынкам (сейчас — `frontend/src/config/markets.ts`, ID: `ag`, `ah`, `bn`, `dz`, `lb`, `mr` для TM; `msk`, `spb`, … для RU).
- Цены по валютам рынков (`TMT`, `RUB`) — **задаются вручную в backend**, не конвертируются.
- Изображения товаров с CDN (хост добавить в `NEXT_PUBLIC_IMAGE_HOSTS`).
