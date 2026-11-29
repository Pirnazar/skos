# SKOS Admin — информационная архитектура и структура для реализации

Прототип: `SKOS Admin.dc.html` (точка входа). Все данные — демонстрационные (Mock API в браузере).

## 1. Информационная архитектура (все разделы реализованы)

| Группа | Разделы | Экран |
|---|---|---|
| Обзор | Главная · Аналитика (продажи, заказы, товары, склад, клиенты, скидки, возвраты, сайт) | AdminDashboard · AdminModule(report) |
| Продажи | Заказы, карточка, ручной заказ · Возвраты и обмены · Клиенты (теги, блокировка, правка) | AdminOrders/Order · AdminModule · AdminCustomers |
| Каталог | Товары и карточка (варианты, витрина, сопутствующие) · Категории (дерево) · Коллекции · Размеры и цвета · Остатки | AdminProducts/ProductEdit · AdminModule · AdminInventory |
| Маркетинг | Промокоды · Скидки и акции · Баннеры · Отзывы · Рассылки | AdminModule |
| Контент | Редактор главной (блоки, порядок, показ, превью, публикация) · Страницы · Меню · SEO · Медиафайлы | AdminModule(home / cards) |
| Финансы | Платежи · Финансовая аналитика · Возвраты средств | AdminModule |
| Логистика | Отгрузки · Доставка (способы, зоны) · Службы доставки | AdminModule |
| Управление | Сотрудники · Роли (матрица прав) · Интеграции · История действий · Настройки (7 вкладок) | AdminModule(matrix/settings) · AdminAudit |
| Аккаунт | Профиль (пароль, 2FA, сессии) · Уведомления · Вход/2FA/сброс/403 · Системные состояния | AdminModule(auth/states) |

Разделы этапов 2–3 описаны декларативно в `skos-admin-modules.js` (список, фильтры, колонки, форма, карточка, действия) и рисуются общим
`AdminModule.dc.html` + `AdminFields` / `AdminSections`. Данные — `skos-admin-ext.js` (ресурсы `/r/:name`, возвраты, платежи, отгрузки, отчёты, настройки, профиль, auth).

## 2. Слои (как в прототипе → как в Next.js)

```
UI (страницы, компоненты)          app/(admin)/orders/page.tsx …
  └─ хуки данных                    useOrders(params) → TanStack Query
      └─ ApiClient (типизированный) lib/api/client.ts  — api.orders.list/get/setStatus…
          └─ Adapter                lib/api/adapters/{mock,http}.ts
```

- Прототип: `skos-admin-api.js` — `SKA.api` (ApiClient), `MockAdapter`, `HttpAdapter(base)`, `SKA.setAdapter()`.
- Каждый экран обрабатывает состояния loading / error / empty / success / denied (`SKA.load`).
- Пагинация, фильтры, сортировка — параметры запроса (`page`, `pageSize`, `q`, `status`, `sort=field:dir`) → готово к серверной реализации.
- Мутации инвалидируют данные событием `data` (в Next.js — `queryClient.invalidateQueries`).

## 3. Модели (TypeScript)

```ts
type Variant = { id; sku; color; size; barcode; price: number|null; active: boolean; photo: string|null;
  min: number; stock: Record<WarehouseId, { onHand: number; reserved: number }> }   // остаток по складу, не суммой
type Product = { id; sku; name; slug; cat; collections: string[]; brand; tags: string[]; short; description;
  price; salePrice: number|null; saleFrom; saleTo; cost; status: 'draft'|'active'|'hidden'|'archived';
  media: { id; src; alt }[]; attrs: { composition; material; fit; season; country; care; sizeChart };
  seo: { title; description }; variants: Variant[]; createdAt; updatedAt }
type Payment = { id; type: 'payment'|'refund'; amount; method; status: 'succeeded'|'failed'|'pending'; txn; at; actor }
type Order = { id; number; createdAt; source: 'site'|'phone'|'manual'; customerId; managerId|null;
  status: 'new'|'confirmed'|'picking'|'ready'|'shipped'|'delivered'|'completed'|'cancelled';
  items: OrderItem[]; delivery: { method; carrier; price; recipient; address; tracking; status; etaFrom; etaTo };
  paymentMethod; payments: Payment[];        // append-only журнал
  history: Event[]; adjustments: { before; after; actor; at; comment }[]; notes; comms }
type Movement = { id; at; variantId; wh; type: 'receipt'|'add'|'remove'|'set'|'ship'|'return'|'initial'; delta; before; after; reason; actor }
type AuditEntry = { id; at; actor; type; action; object; changes: { field; from; to }[]; result; sensitive }
```

Правила, заложенные в Mock-сервер (их же должен проверять backend):
- Статус оплаты **вычисляется** из журнала платежей, а не хранится рядом со статусом заказа.
- Статус заказа меняется только вперёд; отмена — до отгрузки; «Завершён» — только при полной оплате.
- Состав заказа меняется только в статусах «Новый/Подтверждён»; каждая правка — запись в `adjustments` и `history`.
- Отгрузка списывает остаток и резерв движением `ship`; отмена снимает резерв.
- Остаток нельзя опустить ниже резерва; любая корректировка — с причиной и сотрудником.
- Вариант с остатком нельзя удалить — только отключить.

## 4. Группы API (предварительные, не считаются существующими)

`/api/v1/admin/` + `auth/me`, `dashboard`, `orders`, `orders/:id/{status,items,assign,notes,shipping,payments}`, `orders/bulk`,
`products`, `products/:id/duplicate`, `products/bulk`, `inventory`, `inventory/{adjust,receive,threshold,movements}`,
`customers`, `customers/:id/notes`, `search`, `notifications`, `audit-logs`, далее по разделам этапов 2–3.

## 5. Безопасность

- Сессия — httpOnly cookie + CSRF-заголовок (`HttpAdapter`), без токенов в localStorage. 401 → событие `auth:expired`.
- Права: роль → ресурс → `v c e d x a` + особые права (`refunds`, `prices`, `publish`, `pii`, `staff`, `integrations`).
  UI прячет/блокирует действия, **но Mock-сервер проверяет права сам** (403) — так же должен backend.
- Персональные данные маскируются без права `pii`; экспорт клиентов требует `customers.export` + `pii`.
- Ключи платёжных и логистических сервисов в браузер не попадают; данные карт не хранятся.

## 6. Целевой стек

Next.js (App Router) + TypeScript, Tailwind + shadcn/ui (с токенами SKOS: 0 radius, 2px разделители), Lucide, Recharts,
TanStack Query, React Hook Form + Zod (схемы = модели выше).

## 7. Демо-режим прототипа

Меню профиля: «Войти как» (7 ролей), «Имитировать ошибку API», «Медленная сеть», «Сбросить демо-данные».
Изменения сохраняются в localStorage браузера; даты сдвигаются, чтобы «сегодня» всегда было с заказами.
