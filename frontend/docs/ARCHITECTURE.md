# SKOS frontend — архитектура

## Принцип

UI работает только с **доменными моделями** и **контрактами репозиториев**. Откуда пришли данные
(mock или REST) решает один модуль — `src/infrastructure/container.ts` по переменной `DATA_SOURCE`.

```
 Браузер                         Сервер Next.js                               Источник данных
┌──────────────────────┐   ┌──────────────────────────────────────┐   ┌────────────────────────────┐
│ Client Components     │   │ Server Components (страницы, SEO)     │   │ mock: mock-backend.ts      │
│  корзина, избранное,  │──▶│ BFF Route Handlers  /api/*            │──▶│   (DTO контракта)          │
│  фильтры, checkout    │   │      │                                │   │ api:  REST backend         │
│ Zustand (только ID)   │   │      ▼                                │   │   (BACKEND_API_BASE_URL)   │
│ TanStack Query → /api │   │ getRepositories() ─▶ Repositories     │   └────────────────────────────┘
└──────────────────────┘   │   mock adapters | HTTP adapters        │
                            │   Zod-схемы DTO → мапперы → domain     │
                            └──────────────────────────────────────┘
```

* Индексируемые страницы (главная, каталог, товар) — **Server Components**: данные получаются на сервере
  параллельно (`Promise.all`), без каскадов запросов.
* Интерактив — небольшие **Client Components** (карточка товара, панель фильтров, покупка, корзина, checkout).
* Браузер не обращается к backend напрямую — только к BFF (`/api/*`). URL backend, сервисный ключ и будущие
  токены остаются на сервере (`src/config/server-env.ts` помечен `server-only`).

## Слои и папки

| Папка | Назначение |
|---|---|
| `src/domain/models` | Типизированные сущности: `Product`, `ProductVariant`, `Inventory`, `Money`, `CartItem`, `CartValidationResult`, `ShippingMethod`, `PaymentMethod`, `CheckoutDraft`, `CheckoutPreview`, `Order`, `OrderItem`, `Customer`… |
| `src/domain/contracts` | Интерфейсы: `ProductRepository`, `CategoryRepository`, `CartValidationService`, `CheckoutRepository`, `OrderRepository`, `CustomerRepository` |
| `src/domain/services` | Чистая логика: операции корзины (`cart-lines.ts`), варианты и остатки (`inventory.ts`) |
| `src/domain/errors.ts` | `DataSourceError` с видами `unauthorized/forbidden/not_found/conflict/validation/rate_limited/server/network/timeout/…` |
| `src/infrastructure/api` | HTTP-клиент, Zod-схемы DTO, HTTP-адаптеры |
| `src/infrastructure/mock` | Mock-бэкенд (16 демо-товаров, движок фильтров/фасетов, демо-заказы в памяти) и mock-адаптеры |
| `src/infrastructure/mappers` | DTO → доменные модели (общие для mock и API) |
| `src/infrastructure/container.ts` | Выбор источника данных |
| `src/app/[locale]` | Маршруты `/ru/...`, `/tk/...`; `src/app/api` — BFF |
| `src/components` | `ui` (shadcn-подобные примитивы под SKOS), `layout`, `product`, `catalog`, `cart`, `checkout`, `home`, `content`, `account` |
| `src/features` | Клиентские сценарии: URL-состояние каталога, валидация корзины, схема checkout, рынок |
| `src/stores` | Zustand: корзина и избранное (persist, версия схемы, безопасная гидратация) |
| `src/i18n` | Словари `ru`/`tk`, плюрализация (`Intl.PluralRules`), серверный и клиентский доступ |
| `src/config` | Рынки, навигация, сайт/бренд, env (публичные и серверные раздельно) |
| `src/content` | Тексты информационных/юридических страниц и визуальный контент главной |

Правило ESLint `no-restricted-imports` запрещает импорт `@/infrastructure/mock/*` вне слоя infrastructure.

## Ключевые решения

**Деньги.** `Money { amount: int (минорные единицы), currency }`. Сложение/умножение только целыми;
форматирование — `formatMoney`. Конвертации валют нет: цены по рынкам задаются данными, отсутствие цены = `null`.

**Варианты.** Позиция корзины уникальна по `variantId` (цвет × размер). Повторное добавление увеличивает количество,
количество ограничено остатком с учётом уже лежащего в корзине. На странице товара размер, недоступный в выбранном
цвете, не может быть выбран — несоответствие размера и варианта исключено. Фильтр «цвет + размер» в каталоге
проверяет один и тот же вариант.

**Корзина.** В localStorage — только `{variantId, productId, quantity, addedAt}`, схема версионирована (`version: 1`),
при чтении проходит Zod-валидацию и нормализацию (дубликаты объединяются). Гидратация после монтирования
(`skipHydration`) — нет hydration mismatch. Перед показом и оформлением корзина валидируется через
`CartValidationService`: актуальные цены/остатки, уменьшение количества до остатка, блокировка оформления.

**Checkout.** React Hook Form + Zod. Одна схема (`features/checkout/schema.ts`) используется в браузере и
на сервере (mock-бэкенд проверяет черновик заказа той же схемой). Сообщения схемы — коды, текст берётся из словаря.
Данные формы живут только в памяти. Отправка с `Idempotency-Key`. Подтверждение заказа показывается только
по результату операции (ID в httpOnly cookie), демо-заказ явно помечен.

**Каталог и URL.** Все фильтры, сортировка, поиск и «Показать ещё» живут в query-параметрах
(`features/catalog/url-state.ts`). Переход — `router.push` внутри transition + `useOptimistic` для мгновенной
реакции чекбоксов. Комбинации фильтров помечаются `noindex`.

**Локализация и рынок.** Язык — сегмент URL (`/ru`, `/tk`; `src/proxy.ts` перенаправляет адреса без языка).
Рынок (страна/валюта) — независимая функциональная cookie `skos-market`, переключается в подвале и в checkout.

**SEO.** `generateMetadata` с canonical, hreflang (ru, tk, x-default), Open Graph; `sitemap.xml`, `robots.txt`;
JSON-LD `BreadcrumbList` и `Product` (без рейтингов/отзывов; `offers` — только вне mock-режима).

**Состояния.** Loading (skeleton, `loading.tsx`), empty, error (`error.tsx` c `retry()`), disabled, out of stock,
оптимистичные/ожидающие состояния. Уведомления — toast (sonner), без `window.alert`.

## Дизайн-система

Токены — `src/app/globals.css` (`@theme` Tailwind v4): палитра SKOS (#24392F, #F6F5F0, #C9B99E + рампы),
Manrope (`next/font`, кириллица и latin-ext для туркменского), нулевые радиусы, 2px-разделители, тени, анимации,
`prefers-reduced-motion`. Утилиты `container-skos`, `kicker`, `tabular`. Источник — макеты
`../Design/SKOS Modern UI mockups` (`skos-tokens.css`, экраны `Screen*.dc.html`).
