# Подключение backend

## 1. Переключение режима

```bash
# .env.local
DATA_SOURCE=api
BACKEND_API_BASE_URL=https://api.skos.example/api/v1
BACKEND_API_TIMEOUT_MS=8000
BACKEND_API_KEY=            # если backend требует сервисный ключ storefront
NEXT_PUBLIC_SITE_URL=https://skos.example
NEXT_PUBLIC_IMAGE_HOSTS=cdn.skos.example
```

После перезапуска все страницы и BFF работают через `createHttpRepositories` (`src/infrastructure/api/adapters.ts`).
UI, сторы, схемы форм и страницы **не меняются**.

## 2. Что может понадобиться изменить

| Если backend отличается от контракта | Где править |
|---|---|
| Пути, имена query-параметров | `src/infrastructure/api/adapters.ts` (`catalogQueryParams`, пути `storefront/...`) |
| Формат полей ответа | `src/infrastructure/api/dto/schemas.ts` + мапперы `src/infrastructure/mappers/*` |
| Формат ошибок | `apiErrorDto` и `errorFromResponse` в `http-client.ts` |
| Пагинация «Показать ещё» | `src/infrastructure/pagination.ts` |
| Регионы/телефоны/правила checkout по рынкам | `src/config/markets.ts` (или загрузка из backend) |

Ответы backend валидируются Zod-схемами: несоответствие контракту превращается в `DataSourceError("invalid_response")`
и логируется на сервере, а пользователь видит состояние ошибки, а не «сломанную» страницу.

## 3. Чек-лист интеграции

1. Реализовать эндпоинты из `../API_CONTRACT.md`; прогнать Zod-схемы на реальных ответах (`npm run dev` + открыть каталог, товар, корзину, checkout).
2. Валидация корзины и создание заказа — **на backend** (остатки, цены, доступность способов, идемпотентность).
3. `GET /storefront/orders/{id}` — защитить токеном доступа гостевого заказа; передавать его через BFF в httpOnly cookie.
4. Цены по рынкам (`TMT`, `RUB`) — заполнить в backend. Без цены товар не продаётся на этом рынке.
5. Способы доставки/оплаты — отдавать из backend с `isAvailable`. Онлайн-оплата: добавить `payment.redirectUrl` и страницу возврата из платёжного шлюза (сейчас не реализовано).
6. Изображения — CDN-хост в `NEXT_PUBLIC_IMAGE_HOSTS`.
7. Тексты страниц (`src/content/pages.ts`) — заменить утверждёнными или загружать из CMS; снять статус `placeholder`.
8. Реквизиты продавца, контакты, соцсети — `src/config/site.ts`.
9. Логотип — `public/assets/brand/skos-logo.svg` + `siteConfig.brand.logo`.

## 4. Авторизация (будущее)

* Вход/регистрация — через BFF Route Handlers (`/api/auth/*`), токены — **только httpOnly Secure cookies**,
  не localStorage.
* В `getRequestContext` добавить `accessToken` из cookie — он уже прокидывается HTTP-клиентом в `Authorization`.
* `CustomerRepository` (`/me`, `/me/orders`, `/me/addresses`) уже реализован в HTTP-адаптере; страницы
  `src/app/[locale]/account/*` сейчас показывают «Функция пока недоступна» — заменить на реальные экраны.
* Синхронизация корзины и избранного: при входе отправить локальные `variantId`/`productId` в backend и
  объединить; после этого источником истины становится аккаунт.

## 5. Mock-режим

* `DATA_SOURCE=mock` (по умолчанию). Данные — `src/infrastructure/mock/data/*`.
* `MOCK_LATENCY_MS=800` — искусственная задержка для проверки skeleton/loading.
* Демо-заказы хранятся в памяти процесса (до 2 ч, до 200 шт.), номер `DEMO-XXXXXX`, флаг `isDemo: true`.
  Ничего не отправляется продавцу, оплата не проводится.
