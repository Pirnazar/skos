# Подключение фронтенда (Next.js, `../frontend`)

Backend реализует контракт из `API_CONTRACT.md`: пути `/storefront/*` и `/me/*` работают как скрытые алиасы
`/public/*` и `/customer/*`, DTO совпадают с Zod-схемами фронтенда (`frontend/src/infrastructure/api/dto/schemas.ts`).
Код фронтенда в рамках этой работы **не менялся**.

## 1. Переключение на API

```bash
# frontend/.env.local
DATA_SOURCE=api
BACKEND_API_BASE_URL=http://localhost:8000/api/v1     # порт API из backend/.env (SKOS_API_PORT)
BACKEND_API_KEY=                                      # = STOREFRONT_API_KEY backend-а (необязательно в dev)
NEXT_PUBLIC_IMAGE_HOSTS=localhost                     # хост MinIO для next/image; в prod — CDN/S3-домен
NEXT_PUBLIC_DEFAULT_MARKET=RU                         # должен быть в ENABLED_MARKETS backend-а
```

Backend должен быть запущен (`docker compose up -d`), демо-данные загружены (`python -m scripts.seed_demo`).
Демо-каталог повторяет mock-данные фронтенда (те же slug, цвета, размеры), изображения — плейсхолдеры
«SKOS DEMO» из MinIO.

## 2. Что работает без изменений во фронтенде

| Функция фронтенда | Endpoint backend |
|---|---|
| Каталог, фильтры, сортировка, «Показать ещё» | `GET /storefront/products` (фасеты считаются на сервере) |
| Карточка товара, похожие | `GET /storefront/products/{slug}`, `/{id}/related` |
| Поиск и подсказки | `GET /storefront/products?q=`, `GET /storefront/search/suggestions` |
| Категории, коллекции главной | `GET /storefront/categories`, `/storefront/products` с параметрами коллекции |
| Избранное (локальное) | `GET /storefront/products?ids=` |
| Проверка корзины | `POST /storefront/cart/validate` |
| Способы доставки и оплаты | `GET /storefront/shipping-methods`, `/payment-methods` (`isAvailable`, причина недоступности) |
| Предпросмотр и оформление | `POST /storefront/checkout/preview`, `POST /storefront/orders` с `Idempotency-Key` |
| Коды ошибок формы checkout | `fieldErrors` с теми же кодами (`phone`, `emailRequired`, `consentTerms`, `shipping`, `payment` …) |
| Личный кабинет (когда появится) | `GET /me`, `/me/orders`, `/me/orders/{id}`, `/me/addresses` |

Рынок и язык фронтенд передаёт в `X-Market` / `Accept-Language` и `?market=&locale=` — backend понимает оба.

## 3. Что нужно доработать во фронтенде (по отдельному решению)

### 3.1 Доступ к гостевому заказу — `X-Order-Token` (обязательно)

`POST /storefront/orders` возвращает `orderToken` (в теле и в заголовке `X-Order-Token`). Без него
`GET /storefront/orders/{id}` отвечает `404` — это защита от перебора чужих заказов (IDOR). Сейчас BFF кладёт в
cookie `skos-order` только `order.id`, поэтому страница `/order/success` в режиме `api` не покажет детали заказа.

Минимальная правка (3 места):
1. `infrastructure/api/adapters.ts` → `orders.submit`: сохранить `dto.orderToken` (добавить поле в `orderDto`
   как `z.string().nullable().optional()`), вернуть его BFF-у вместе с заказом.
2. `app/api/orders/route.ts`: записать токен в httpOnly cookie (как сейчас `order.id`) и **не** отдавать его в
   JSON браузеру.
3. `orders.getById`: передавать заголовок `X-Order-Token` из cookie.

### 3.2 Онлайн-оплата — `payment.redirectUrl`

Если выбран способ `online`, ответ заказа содержит `payment: {required: true, redirectUrl}`. Фронтенд должен
перенаправить покупателя на `redirectUrl`; провайдер вернёт его на `PAYMENT_RETURN_URL`
(`/{locale}/order/success`). **Статус оплаты определяет только webhook**, страница возврата лишь перечитывает
заказ (`paymentStatus: pending → paid`). Повторная попытка оплаты — `POST /storefront/orders/{id}/payment`
с `X-Order-Token`. Пока фронтенд этого не умеет, отключите онлайн-оплату в админке
(`PATCH /admin/payment-methods/{id} {"isEnabled": false}`) — останется оплата при получении.

В dev онлайн-оплата идёт через mock-провайдер: `redirectUrl` = `{PUBLIC_SITE_URL}/dev/mock-payment?paymentId=…`
(такой страницы во фронтенде нет — её можно не делать). Результат оплаты имитируется вызовом
`POST /api/v1/dev/mock-payments/{paymentId}/succeeded` (или `cancelled`), который отправляет подписанный webhook,
как настоящий провайдер. Это **не** настоящая оплата; в production маршрут и провайдер отключены.

### 3.3 Авторизация покупателя (когда будут экраны кабинета)

* Вход/регистрация/refresh — через BFF Route Handlers; токены хранить **только** в httpOnly Secure cookie.
* Refresh-токен одноразовый: при каждом `POST /customer/auth/refresh` сохраняйте новую пару. Параллельные
  refresh в течение 10 секунд допускаются (несколько вкладок), позже повтор старого токена отзывает сессию.
* После входа: `POST /customer/cart/merge` (с `X-Cart-Token` гостевой корзины) и
  `POST /customer/favorites/merge` (локальные `productId`).
* Маркетинговое согласие — отдельный чекбокс, по умолчанию **снят**; `PUT /customer/consents/marketing`.

### 3.4 Контент из CMS (необязательно)

`GET /public/home`, `/pages/{slug}`, `/faq`, `/settings`, `/legal/{kind}` позволяют заменить статические тексты
(`src/content/pages.ts`, `src/config/site.ts`). Реквизиты продавца в `/settings` появляются только после
подтверждения юридического профиля (`seller: null` до этого).

## 4. Production

* `BACKEND_API_BASE_URL=https://api.<домен>/api/v1`; запросы идут с сервера Next.js (BFF), не из браузера.
* Задайте одинаковые `BACKEND_API_KEY` (фронтенд) и `STOREFRONT_API_KEY` (backend). По этому ключу backend
  понимает, что запросы идут от BFF, и не ограничивает весь магазин как одного клиента (BFF сам ограничивает
  частоту по IP покупателя). Если BFF передаёт заголовок `X-Client-IP` с IP покупателя, backend применяет лимиты
  и записывает в журнал согласий именно его.
* `CORS_ALLOW_ORIGINS` нужен только для запросов из браузера (админ-панель); BFF работает server-to-server.
* `NEXT_PUBLIC_IMAGE_HOSTS` = хост из `MEDIA_PUBLIC_BASE_URL`.

## 5. Проверка

```bash
curl "http://localhost:8000/api/v1/storefront/products?market=RU&locale=ru&page_size=2"
docker compose exec api python -m scripts.smoke_test      # полный сценарий гостевого заказа
```
