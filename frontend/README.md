# SKOS — frontend интернет-магазина мужской одежды

«Хороший стиль должен быть доступен каждому.»

Next.js 16 (App Router) · React 19 · TypeScript 6 (strict) · Tailwind CSS 4 · shadcn/ui-примитивы (Radix) ·
TanStack Query 5 · Zustand 5 · React Hook Form + Zod 4 · Lucide · Vitest · Playwright.

Frontend работает в двух режимах: **Mock** (демо-данные) и **API** (REST backend). Переход между ними —
только переменные окружения; интерфейс и бизнес-логика не переписываются. Подробности:
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), [API_CONTRACT.md](../API_CONTRACT.md),
[docs/BACKEND_INTEGRATION.md](docs/BACKEND_INTEGRATION.md).

## Быстрый старт

Требуется Node.js ≥ 20.9. Все команды выполняются из папки `frontend/`:

```bash
cd frontend
```

```bash
npm install
```

```bash
cp .env.example .env.local
```

```bash
npm run dev
```

Откройте http://localhost:3000 — произойдёт перенаправление на `/ru` (или `/tk` по языку браузера).

## Скрипты

| Команда | Что делает |
|---|---|
| `npm run dev` | Dev-сервер |
| `npm run build` / `npm start` | Production-сборка и запуск |
| `npm run typecheck` | TypeScript (strict) |
| `npm run lint` | ESLint (Next.js core-web-vitals + TypeScript) |
| `npm test` | Unit-тесты Vitest |
| `npm run test:e2e:install` | Установка Chromium для Playwright (один раз) |
| `npm run test:e2e` | E2E Playwright: собирает production-версию и прогоняет сценарии на 1440px и 390px |
| `npm run check` | typecheck + lint + unit + build |

## Mock Mode и API Mode

| | Mock (`DATA_SOURCE=mock`, по умолчанию) | API (`DATA_SOURCE=api`) |
|---|---|---|
| Данные | 16 демо-товаров из макетов, варианты цвет × размер с остатками | REST backend по [контракту](../API_CONTRACT.md) |
| Заказ | Демо-заказ `DEMO-XXXXXX` в памяти сервера, явно помечен как тестовый | `POST /storefront/orders` |
| Оплата | Не проводится | Не реализована (нужен платёжный провайдер) |

Переключение на API: в `.env.local` указать `DATA_SOURCE=api` и `BACKEND_API_BASE_URL`, перезапустить сервер.

## Переменные окружения

| Переменная | Где доступна | По умолчанию | Назначение |
|---|---|---|---|
| `DATA_SOURCE` | сервер | `mock` | `mock` или `api` |
| `BACKEND_API_BASE_URL` | сервер | `http://localhost:8000/api/v1` | Базовый URL REST API |
| `BACKEND_API_TIMEOUT_MS` | сервер | `8000` | Таймаут запросов к backend |
| `BACKEND_API_KEY` | сервер | — | Сервисный ключ storefront → backend (`X-Storefront-Key`) |
| `MOCK_LATENCY_MS` | сервер | `0` | Искусственная задержка mock-данных |
| `NEXT_PUBLIC_SITE_URL` | браузер | `http://localhost:3000` | Canonical, hreflang, sitemap, Open Graph |
| `NEXT_PUBLIC_DEFAULT_MARKET` | браузер | `TM` | Рынок по умолчанию |
| `NEXT_PUBLIC_ENABLED_MARKETS` | браузер | `TM,RU` | Доступные рынки (страна + валюта) |
| `NEXT_PUBLIC_IMAGE_HOSTS` | браузер | — | Хосты изображений CDN для `next/image` |

Серверные переменные читаются только в `src/config/server-env.ts` (модуль `server-only`) и не попадают в клиентский bundle.

## Endpoint'ы, которые потребуются от backend

`GET /storefront/categories` · `GET /storefront/products` · `GET /storefront/products/{slug}` ·
`GET /storefront/products/{id}/related` · `GET /storefront/search/suggestions` ·
`POST /storefront/cart/validate` · `GET /storefront/shipping-methods` · `GET /storefront/payment-methods` ·
`POST /storefront/checkout/preview` · `POST /storefront/orders` · `GET /storefront/orders/{id}` ·
в будущем `GET /me`, `/me/orders`, `/me/orders/{id}`, `/me/addresses`. Форматы — [API_CONTRACT.md](../API_CONTRACT.md).

## Что реализовано

* Главная (hero, категории, новинки с вкладками, популярные — карусель, рекомендации SKOS, баннер, «О бренде»).
* Каталог `/[locale]/catalog`: поиск, фильтры (категория, размер, цвет, материал, цена, наличие, новинки) с фасетными
  счётчиками, сортировка, чипы, сброс, «Показать ещё», состояние в URL, боковая панель / мобильная выдвижная панель,
  skeleton, пустая выдача, ошибка с повтором.
* Товар `/[locale]/product/[slug]`: галерея (миниатюры, зум, свайп на mobile), цвета и размеры строго по вариантам,
  остаток выбранного варианта, количество в пределах остатка, таблица размеров, избранное, закреплённая панель
  покупки и выбор размера в bottom sheet на mobile, похожие товары, JSON-LD.
* Избранное (только ID в localStorage, данные — актуальные), корзина (валидация через API, объединение по variantId,
  смена размера с проверкой остатка, undo удаления), checkout (RHF + Zod, доставка/оплата из репозитория,
  PreviewCheckout, SubmitOrder с идемпотентностью), подтверждение `/order/success` (демо и статус ошибки).
* RU/TK локализация, отдельный выбор рынка TMT/RUB, информационные и юридические страницы (черновики явно помечены),
  заготовки личного кабинета («Функция пока недоступна»), SEO (metadata, canonical, hreflang, OG, sitemap, robots,
  JSON-LD), 404.

## Что зависит от backend / ещё не реализовано

* Реальные товары, цены (в т.ч. RUB), остатки, изображения, размерные сетки.
* Создание реальных заказов, уведомления покупателю, защищённый просмотр гостевого заказа по токену.
* Онлайн-оплата и выдача кассовых чеков — не подключены (способ показан неактивным).
* Тарифы и сроки доставки, пункты самовывоза.
* Регистрация, вход, профиль, адреса, история заказов, синхронизация корзины/избранного с аккаунтом.
* Аналитика и маркетинговые трекеры не подключены; cookie-баннер не нужен, пока используются только
  функциональные cookie/localStorage (язык, рынок, корзина, избранное). При подключении трекеров — добавить механизм согласия.

## Перед production-запуском

1. **Логотип:** оригинальный файл в дизайн-ресурсах отсутствует — в шапке и подвале показан помеченный пунктиром
   placeholder (как в макетах). Добавить `public/assets/brand/skos-logo.svg` и указать в `src/config/site.ts`.
2. **Фото:** заменить демо-иллюстрации (низкое разрешение, не товары SKOS) собственной съёмкой.
3. **Юридическое:** утвердить и заменить черновики в `src/content/pages.ts` (политика ПД, согласие, условия
   продажи, доставка, оплата, возврат), заполнить реквизиты продавца и контакты в `src/config/site.ts`.
   Для РФ — проверка юристом: 152-ФЗ, дистанционная торговля, защита прав потребителей, 54-ФЗ, платёжные правила.
4. **Тексты TK** — вычитка носителем языка (словарь — рабочий черновик из макетов).
5. Подключить backend (`DATA_SOURCE=api`), задать `NEXT_PUBLIC_SITE_URL`, проверить sitemap.
6. Rate limiting и защита от ботов для `POST /api/orders` на уровне инфраструктуры (сейчас — простой лимит в памяти).
7. Мониторинг ошибок (Sentry или аналог) — после решения о согласии/хранении данных.

## Аудит дизайн-ресурсов

* Источник истины — архив `SKOS Modern UI mockups (1).zip` (скопирован в `../Design/SKOS Modern UI mockups/`):
  токены, UI Kit, экраны Home/Catalog/Product/Cart/Checkout/Success, словари RU/TM, 16 демо-товаров, демо-фото.
* `../Design/*.png` — ранние концепты; использованы для сверки композиции.
* **Отсутствовали:** оригинальный файл логотипа SKOS (в макетах и PDF концепций прямо указано «вставить из
  оригинального файла бренда»), фотографии товаров SKOS в нормальном разрешении, утверждённые юридические тексты,
  реквизиты, контакты, ссылки на соцсети, тарифы доставки.
