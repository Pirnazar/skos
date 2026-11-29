# Подключение админ-панели

Админ-панель реализована в `../frontend` и доступна на `/admin`, с серверным BFF и httpOnly-cookie.
Подключение и возможности описаны в [frontend/docs/ADMIN.md](../../frontend/docs/ADMIN.md).
Backend предоставляет полный Admin API (`/api/v1/admin/*`). Все проверки прав, цен, остатков и переходов статусов
выполняются на сервере; UI только отображает то, что разрешено.

## 1. Окружение

```bash
# backend/.env
CORS_ALLOW_ORIGINS=http://localhost:3000,http://localhost:5173    # origin админки
DATA_ENCRYPTION_KEY=...             # шифрование секретов (python -m scripts.generate_keys)
```

Первый администратор: `docker compose exec api python -m scripts.create_admin` (пароль вводится интерактивно,
не хранится в коде) или `FIRST_ADMIN_EMAIL` / `FIRST_ADMIN_PASSWORD` при первом запуске `migrate`.

Типы для TypeScript: `make openapi && npx openapi-typescript openapi.json -o src/api/schema.d.ts`.

## 2. Вход и сессия

```
POST /admin/auth/login {email, password}
  → {status: "authenticated", tokens}                   вход только по паролю, без второго фактора
POST /admin/auth/refresh {refreshToken}  → новая пара (старый refresh одноразовый)
POST /admin/auth/logout
```

* Access token — 10 минут, refresh — 12 часов. Храните токены в памяти + httpOnly cookie через свой BFF, не в
  `localStorage`.
* Токен покупателя в `/admin` не принимается (разные audience). Заблокированный сотрудник или сотрудник,
  у которого отозвали сессии (`DELETE /admin/staff/{id}/sessions`), теряет доступ при следующем запросе.

## 3. Меню и права

`GET /admin/me` → `{id, email, firstName, lastName, roles, permissions}`.
Стройте меню по `permissions`; сервер всё равно проверяет права на каждом маршруте и отвечает
`403 {"error": {"code": "forbidden", "details": {"missing": ["orders.write"]}}}` (попытка пишется в аудит).

| Роль | Назначение |
|---|---|
| `super_admin` | Всё, включая назначение `admin` / `super_admin` |
| `admin` | Всё, кроме назначения привилегированных ролей |
| `catalog_manager` | Товары, категории, коллекции, медиа, контент; просмотр остатков и промокодов |
| `order_manager` | Заказы, доставка, возвраты, возвраты денег, покупатели (с ПДн), маркировка, аналитика |
| `warehouse_manager` | Остатки и корректировки, просмотр заказов (ПДн маскированы), маркировка |
| `support` | Просмотр заказов и покупателей (с ПДн), возвратов, каталога |

Права (`dashboard.read`, `catalog.write`, `customers.pii_read` …) — `GET /admin/roles`; полный каталог —
`app/modules/auth/permissions.py`.

**Защита от самоповышения прав:** нельзя менять свои роли; `admin`/`super_admin` назначает только
`super_admin`; выдать роль можно, только если у вас есть все её права.

## 4. Экраны и endpoints

| Экран | Endpoints | Примечания |
|---|---|---|
| Дашборд | `GET /dashboard/summary`, `/analytics/sales?date_from=&date_to=`, `/analytics/top-products` | В ответе `definitions` — точные определения метрик (что считается выручкой) |
| Товары | `GET/POST /products`, `GET/PATCH/DELETE /products/{id}` | Фильтры по статусу, категории, поиску; удаление товара с заказами → архив |
| Цены | `PUT /products/{id}/prices` | По валютам рынков (RUB, TMT), без конвертации; переопределение на вариант — в `variants` |
| Варианты | `POST /products/{id}/variants`, `/variants/generate` (все комбинации цвет×размер), `PATCH/DELETE` | SKU уникален |
| Фото | `POST /products/{id}/images` (multipart: `file`, `alt`, `color_code`, `is_primary`), `PUT …/images/order`, `PATCH`, `DELETE`, `PUT …/{imageId}/file` | JPEG/PNG/WebP до 10 МБ → WebP + миниатюры; SVG запрещён |
| Публикация | `POST /products/{id}/publish | hide | archive`, `POST /products/bulk` | `409 not_publishable` + список проблем |
| Импорт/экспорт | `POST /products/import` (multipart CSV, upsert по SKU; `dry_run=true` по умолчанию — сначала проверка), `GET /products/export.csv` | Отчёт об ошибках по строкам |
| Справочники | `/categories`, `/collections`, `/colors`, `/sizes`, `/materials`, `/product-types`, `/size-guides` | Общий CRUD |
| Склад | `GET /inventory`, `POST /inventory/adjustments {variantId, delta | onHand, reason, comment}`, `/movements`, `/reservations` | Атомарно, с журналом; нельзя уйти ниже зарезервированного |
| Заказы | `GET /orders?q=&status=&payment_status=&fulfillment_status=&requires_attention=&date_from=&date_to=&sort=`, `GET /orders/{id}` | `allowedTransitions` — какие кнопки показывать |
| Статус заказа | `POST /orders/{id}/transitions {to, comment}` | Только по state machine; `paid` ставит только платёж |
| Доставка | `PUT /orders/{id}/shipment`, `POST …/shipment/events`, `PATCH …/shipping-cost` | Трек-номер, события |
| Оплата при получении | `POST /orders/{id}/mark-paid` | Только для офлайн-способов |
| Возврат денег | `POST /orders/{id}/refunds {amount, reason}` + `Idempotency-Key` | Не больше оплаченного |
| Маркировка | `POST /marking-codes/import`, `POST /orders/{id}/marking-codes` | Без кодов отгрузка маркируемого товара блокируется |
| Требует внимания | `POST /orders/{id}/resolve-attention` | Например, сумма платежа не совпала |
| Возвраты товара | `GET /returns`, `approve`, `reject {comment}`, `receive {items: [{returnItemId, condition}]}`, `refund` | Деньги — только после получения товара |
| Покупатели | `GET /customers`, `/{id}` (доступ к ПДн журналируется), `block`, `unblock`, `export`, `anonymize {confirm: "ANONYMIZE"}` | Без `customers.pii_read` e-mail/телефон маскированы |
| Запросы ПДн | `GET /privacy-requests`, `PATCH /{id} {status, resolution}` | Срок — 10 рабочих дней (`dueAt`) |
| Промокоды | `/promotions` CRUD | После первого использования условия меняются только через `PATCH` (вкл/выкл, лимит, срок) |
| Контент | `/banners`, `/home-blocks`, `/pages`, `/faq`, `/media` | Статусы draft/published |
| Настройки | `GET /settings`, `PUT /settings/{key}` (`brand`, `contacts`, `socials`, `seo`, `checkout`, `returns_policy`, `data_retention`, `launch_checklist`) | Значения валидируются схемой |
| Доставка/оплата | `/shipping-methods`, `/payment-methods` | Тарифы — вручную; провайдер без ключей недоступен |
| Сотрудники | `GET /roles`, `/staff` CRUD | См. защиту от самоповышения |
| Право | `/compliance/merchant-profile`, `/compliance/legal-documents`, `/compliance/readiness`, `/compliance/consents`, `/compliance/retention/run` | См. legal-readiness.md |
| Журнал | `GET /audit-logs?action=&entity_type=&entity_id=&actor_user_id=&result=&date_from=` | Кто, когда, что изменил (diff) |
| Интеграции | `GET /integrations` | `ready` / `requires_sandbox_verification` / `not_connected` |

## 5. Рекомендации для UI

* Показывайте `allowedTransitions` заказа, а не собственную логику статусов.
* Для денежных полей вводите рубли, отправляйте копейки (`Math.round(value * 100)`).
* Для `refunds` генерируйте `Idempotency-Key` один раз на открытие диалога, чтобы двойной клик не создал два
  возврата.
* Чек-лист `GET /compliance/readiness` — на видном месте до запуска продаж.
