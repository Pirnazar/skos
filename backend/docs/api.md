# API

Полная интерактивная спецификация — Swagger UI `/docs` и `GET /api/v1/openapi.json` (в production отключены
через `API_DOCS_ENABLED=false`; схему можно выгрузить офлайн: `make openapi`). Здесь — соглашения и обзор.

## Соглашения

| | |
|---|---|
| Базовый путь | `/api/v1` |
| Формат | JSON. Поля тела и ответа — **camelCase**; query-параметры — snake_case |
| Деньги | `{"amount": 249000, "currency": "RUB"}` — целые минорные единицы (копейки / тенге) |
| Время | ISO 8601 в UTC (`2026-10-09T07:24:09Z`) |
| ID | UUID; заказы также имеют номер `SK-000123` |
| Рынок | `?market=RU\|TM` или заголовок `X-Market` (по умолчанию `DEFAULT_MARKET`) |
| Язык | `?locale=ru\|tk` или `Accept-Language` |
| Пагинация | `?page=1&page_size=24` → `{"items": [...], "page", "pageSize", "total"}` |
| Трассировка | `X-Request-ID` в каждом ответе (можно передать свой) |

### Ошибки

Единый формат для всех ошибок, включая 404 и ошибки валидации:

```json
{ "error": { "code": "validation_failed", "message": "…", "fieldErrors": { "phone": ["phone"] }, "details": {} } }
```

| HTTP | `code` (примеры) | Когда |
|---|---|---|
| 400 | `invalid_json`, `idempotency_key_required`, `idempotency_key_invalid` | Некорректный запрос |
| 401 | `unauthorized`, `token_expired`, `invalid_credentials` | Нет/неверный токен |
| 403 | `forbidden` (+ `details.missing` — недостающие права) | Нет прав |
| 404 | `not_found` | Нет объекта **или нет доступа к чужому объекту** (не раскрываем существование) |
| 409 | `cart_changed`, `insufficient_stock`, `invalid_transition`, `refund_exceeds_captured`, `not_publishable` | Конфликт состояния |
| 413 | `payload_too_large` | Тело больше лимита (1 МБ; загрузка изображений — 10 МБ) |
| 422 | `validation_failed`, `idempotency_key_reused`, `invalid_image`, `mime_mismatch` | Неверные данные |
| 429 | `rate_limited` (+ `Retry-After`) | Превышен лимит запросов |
| 501 | `not_implemented` | Функция требует неподключённой интеграции (вход по SMS) |
| 502/503 | `integration_error`, `integration_not_configured` | Ошибка/отсутствие внешнего провайдера |

## Аутентификация

**Покупатель** — `POST /customer/auth/register | login` → `{accessToken, refreshToken, expiresIn, refreshExpiresIn}`.
Access token (15 мин) передаётся как `Authorization: Bearer …`. `POST /customer/auth/refresh` выдаёт **новую пару**;
старый refresh-токен становится недействительным. Повторное использование уже заменённого refresh-токена (кража)
отзывает всю цепочку сессий. Блокировка после 5 неверных паролей; лимиты по IP и по аккаунту.

**Администратор** — отдельная audience JWT (токен покупателя не принимается в `/admin`), access 10 мин,
refresh 12 ч. `POST /admin/auth/login` → `{status: "authenticated", tokens}` (вход по паролю, без второго фактора).

**Гость** — без аккаунта: корзина по `X-Cart-Token`, заказ по `X-Order-Token` (выдаются сервером один раз,
хранятся в БД только как хеш).

## Идемпотентность

`POST /public/orders`, `POST /customer/checkout/submit` и `POST /admin/orders/{id}/refunds` требуют заголовок
`Idempotency-Key` (8–100 символов `A-Za-z0-9_-`, например UUID v4, новый на каждую *попытку оформления*, тот же — на повторы).

* Повтор с тем же ключом и тем же телом → тот же ответ, заголовок `Idempotent-Replayed: true`.
* Тот же ключ с другим телом → `422 idempotency_key_reused`.
* Параллельные дубли → один заказ (проверено тестом).

## Endpoints

Ниже — перечень по областям. Схемы запросов/ответов — в OpenAPI.

### Public (`/api/v1/public`, без авторизации)

| Метод | Путь | Назначение |
|---|---|---|
| GET | `/products` | Каталог: `q`, `category`, `size`, `color`, `material`, `collection`, `price_min`, `price_max`, `in_stock`, `new`, `ids`, `sort=popular\|new\|price_asc\|price_desc\|relevance`, пагинация. Ответ включает фасеты |
| GET | `/products/{slug}` | Карточка товара: варианты, остатки (`available`), цены рынка, изображения |
| GET | `/products/{id}/related` | Похожие товары |
| GET | `/search?q=` | Быстрые подсказки |
| GET | `/categories`, `/collections` | Навигация |
| GET | `/home`, `/banners`, `/pages/{slug}`, `/faq`, `/settings` | Контент и настройки бренда |
| GET | `/markets` | Рынки, валюты, регионы, правила телефона/индекса |
| GET | `/legal/{kind}` | Текущая версия юридического документа |
| POST | `/cart/validate` | Проверка локальной корзины: статусы строк (`ok`, `quantity_adjusted`, `out_of_stock`, `price_unavailable`, `not_found`), альтернативы |
| GET | `/shipping-methods`, `/shipping-methods/{code}/pickup-points`, `/payment-methods` | Способы с `isAvailable` |
| POST | `/checkout/preview` | Итог без создания заказа (промокод, доставка) |
| POST | `/orders` | Гостевой заказ (`Idempotency-Key`) → `201` + `orderToken` |
| GET | `/orders/{id}` | Заказ по `X-Order-Token` |
| POST | `/orders/{id}/payment` | Начать/повторить онлайн-оплату → `redirectUrl` |
| POST | `/orders/{id}/cancel` | Отмена гостем (до подтверждения/оплаты) |

### Customer (`/api/v1/customer`, Bearer токен покупателя)

* **auth** — `register`, `login`, `refresh`, `logout`, `logout-all`, `password/forgot|reset|change`,
  `email/verify|resend`, `phone/otp` (501 до подключения SMS).
* **профиль** — `GET|PATCH /me`, `addresses` (CRUD), `favorites` (+ `merge`), `consents`,
  `PUT consents/marketing`, `privacy/requests`, `privacy/export`.
* **корзина** — `POST|GET|DELETE /cart`, `cart/items` (add/patch/delete), `cart/promo`, `cart/merge`
  (гостевая → аккаунт после входа). Работает и для гостя с `X-Cart-Token`.
* **заказы** — `checkout/preview`, `checkout/submit`, `orders`, `orders/{id}`, `orders/{id}/cancel`,
  `orders/{id}/payment`, `orders/{id}/returns`, `returns`, `returns/{id}/cancel`.

### Admin (`/api/v1/admin`, Bearer токен администратора + права)

| Область | Маршруты | Право |
|---|---|---|
| Профиль | `GET /me` (роли и права для меню) | — |
| Дашборд, аналитика | `/dashboard/summary`, `/analytics/sales`, `/analytics/top-products` | `dashboard.read`, `analytics.read` |
| Товары | `/products` CRUD, `prices`, `publish/hide/archive`, `variants` (+ `generate`), `images` (загрузка, порядок, замена), `bulk`, `import`, `export.csv` | `catalog.*`, `media.write` |
| Справочники | `/categories`, `/collections` (+ состав), `/colors`, `/sizes`, `/materials`, `/product-types`, `/size-guides` | `catalog.write` |
| Склад | `/inventory`, `/inventory/adjustments`, `/inventory/movements`, `/inventory/reservations`, `/warehouses` | `inventory.*` |
| Заказы | `/orders` (поиск, фильтры), `export.csv`, `{id}`, `transitions`, `notes`, `shipment` (+ `events`), `shipping-cost`, `refunds`, `mark-paid`, `resolve-attention`, `marking-codes` | `orders.*`, `refunds.create`, `marking.manage` |
| Платежи | `/payments`, `/refunds` | `payments.read` |
| Возвраты | `/returns`, `approve`, `reject`, `receive`, `refund`, создание от имени покупателя | `returns.*` |
| Покупатели | `/customers` (маскировано без `customers.pii_read`), `block/unblock`, `anonymize`, `export`, `/privacy-requests` | `customers.*` |
| Сотрудники | `/roles`, `/staff` CRUD, `DELETE /staff/{id}/sessions` | `staff.*` |
| Промокоды | `/promotions` CRUD | `promotions.*` |
| Контент | `/banners`, `/home-blocks`, `/pages`, `/faq`, `/media`, `/settings/{key}` | `content.*`, `settings.*` |
| Доставка/оплата | `/shipping-methods`, `/payment-methods` | `shipping.manage`, `payment_settings.manage` |
| Право | `/compliance/merchant-profile`, `/compliance/legal-documents`, `/compliance/readiness`, `/compliance/consents`, `/compliance/retention/run`, `/marking-codes` | `compliance.*`, `marking.manage` |
| Система | `/audit-logs`, `/integrations` | `audit.read`, `settings.read` |

### Webhooks

`POST /api/v1/webhooks/payments/{provider}` (`yookassa`, `tbank`, `mock` только в dev) — см.
[payment-flow.md](payment-flow.md).

### Совместимость с текущим фронтендом

Фронтенд (`frontend/src/infrastructure/api/adapters.ts`) вызывает `/storefront/*` и `/me/*`. Эти пути
обслуживаются теми же обработчиками, что `/public/*` и `/customer/*`, и скрыты из OpenAPI.

## Генерация TypeScript-клиента

```bash
make openapi                                          # → backend/openapi.json
npx openapi-typescript backend/openapi.json -o admin/src/api/schema.d.ts
```

Типы можно использовать с `openapi-fetch` или собственным fetch-клиентом. Существующий фронтенд использует
свои Zod-схемы — генерация для него не обязательна.
