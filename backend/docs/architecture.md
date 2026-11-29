# Архитектура

## Принципы

* **Модульный монолит.** Один процесс API, один worker, одна БД. Модули разделены по доменам и общаются через
  сервисные функции, а не через HTTP. Микросервисов нет — для одного магазина они добавили бы только сложность.
* **Backend — источник истины.** Цены, скидки, остатки, доступность способов доставки/оплаты, итоговая сумма
  заказа вычисляются только на сервере. Любые цены из запроса клиента игнорируются.
* **Деньги — целые копейки (минорные единицы)** в `BIGINT`, валюта рядом (`RUB`, `TMT`). Курсов и конвертации нет:
  цена задаётся вручную для каждой валюты.
* **Время — UTC** (`timestamptz`). Часовой пояс бизнеса (`BUSINESS_TIMEZONE`) используется только для «сегодня»
  в дашборде.
* **Идентификаторы — UUID.** Номер заказа для людей — отдельное поле `SK-000123` (последовательность PostgreSQL).
* **Ничего не «делаем вид».** Неподключённые интеграции явно отвечают `isAvailable: false` / `501` / `503`.

## Слои внутри модуля

```
router (FastAPI: валидация входа, права, rate limit)  →  service (бизнес-правила, транзакции)  →  models (SQLAlchemy)
                                                       ↘  integrations/* (провайдеры за интерфейсами)
schemas.py — Pydantic DTO (camelCase наружу), presenters — сборка ответов
```

Транзакция = один HTTP-запрос (`get_session`), commit в конце сервиса. Конкурентные операции защищены блокировками
строк (`SELECT … FOR UPDATE`) и уникальными индексами, а не проверками «прочитал — записал».

## Модули

| Модуль | Ответственность |
|---|---|
| `catalog` | Товары, варианты (цвет × размер), цены по валютам, категории, коллекции, справочники, поиск (PostgreSQL FTS + pg_trgm), фасеты, CSV импорт/экспорт, правила публикации |
| `inventory` | Остатки по (вариант, склад), резервы, журнал движений, корректировки |
| `cart` | Гостевая (по `X-Cart-Token`) и пользовательская корзина, слияние при входе, проверка корзины |
| `checkout` | Предпросмотр и оформление заказа, `Idempotency-Key`, ценообразование |
| `orders` | Заказ со снимками позиций, state machine, история статусов, заметки, отгрузки |
| `payments` | Платежи, события провайдеров, возвраты денег, фискальные чеки (54-ФЗ) |
| `shipping` | Способы доставки, ручные тарифы, отправления и трекинг |
| `promotions` | Промокоды: процент/фикс, области действия, лимиты, погашения |
| `content` | Баннеры, блоки главной, страницы, FAQ, настройки магазина, способы доставки/оплаты |
| `media` | Загрузка изображений, проверка содержимого, WebP и миниатюры, S3 |
| `users`, `auth` | Покупатели и сотрудники, сессии, JWT, адреса, избранное |
| `admin` | RBAC, журнал аудита, дашборд, общий CRUD для справочников |
| `returns` | Заявки на возврат товара, приёмка, возврат денег |
| `compliance` | Согласия, юридические документы (версии), запросы субъектов ПДн, сроки хранения, профиль продавца, коды маркировки, чек-лист готовности |
| `notifications` | Transactional outbox писем, шаблоны |
| `analytics` | Сводка и отчёты по продажам с явными определениями метрик |

## Пространства API

```
/api/v1/public/*      витрина, без авторизации (гостевой заказ — по X-Order-Token)
/api/v1/customer/*    личный кабинет (JWT audience "customer")
/api/v1/admin/*       управление (JWT audience "admin" + RBAC на каждом маршруте)
/api/v1/webhooks/*    уведомления платёжных провайдеров
/api/v1/storefront/*  скрытый алиас /public для существующего фронтенда
/api/v1/me/*          скрытый алиас части /customer для существующего фронтенда
/api/v1/dev/*         только APP_ENV=development|test и PAYMENT_MOCK_ENABLED=true
```

## ER-диаграмма (основные сущности)

```mermaid
erDiagram
    CATEGORY ||--o{ PRODUCT : contains
    PRODUCT ||--o{ PRODUCT_VARIANT : has
    PRODUCT ||--o{ PRODUCT_PRICE : "price per currency"
    PRODUCT_VARIANT ||--o{ VARIANT_PRICE : "price override"
    PRODUCT ||--o{ PRODUCT_IMAGE : has
    PRODUCT }o--o{ COLLECTION : "product_collections"
    COLOR ||--o{ PRODUCT_VARIANT : ""
    SIZE ||--o{ PRODUCT_VARIANT : ""
    PRODUCT_VARIANT ||--o{ INVENTORY : "per warehouse"
    WAREHOUSE ||--o{ INVENTORY : ""
    INVENTORY ||--o{ INVENTORY_MOVEMENT : ledger
    PRODUCT_VARIANT ||--o{ INVENTORY_RESERVATION : ""
    USER ||--o{ CART : ""
    CART ||--o{ CART_ITEM : ""
    USER ||--o{ ORDER : places
    ORDER ||--o{ ORDER_ITEM : "snapshot lines"
    ORDER ||--o{ ORDER_STATUS_HISTORY : ""
    ORDER ||--o{ INVENTORY_RESERVATION : holds
    ORDER ||--o{ PAYMENT : ""
    PAYMENT ||--o{ PAYMENT_EVENT : "webhooks (dedup)"
    PAYMENT ||--o{ REFUND : ""
    ORDER ||--o{ FISCAL_RECEIPT : "54-FZ"
    ORDER ||--o| SHIPMENT : ""
    SHIPMENT ||--o{ SHIPMENT_TRACKING_EVENT : ""
    ORDER ||--o{ RETURN : ""
    RETURN ||--o{ RETURN_ITEM : ""
    PROMOTION ||--o{ PROMOTION_REDEMPTION : ""
    ORDER ||--o| PROMOTION_REDEMPTION : ""
    ORDER_ITEM ||--o{ MARKING_CODE : "assigned at packing"
    USER ||--o{ CUSTOMER_CONSENT : gives
    LEGAL_DOCUMENT ||--o{ CUSTOMER_CONSENT : "version agreed to"
    USER ||--o{ DATA_SUBJECT_REQUEST : files
    USER }o--o{ ROLE : user_roles
    ROLE }o--o{ PERMISSION : role_permissions
    USER ||--o{ AUDIT_LOG : "actor"
```

## Бизнес-состояния

* **Заказ** — `pending_payment | pending_confirmation → paid → processing → packed → shipped → delivered →
  completed`, плюс `cancelled`, `return_requested`, `returned`. Отдельно `paymentStatus` и `fulfillmentStatus`.
  Подробно: [order-lifecycle.md](order-lifecycle.md).
* **Платёж** — `pending → waiting_for_capture → succeeded | cancelled | failed`. **Возврат денег** — `pending →
  succeeded | failed`. **Чек** — `pending | sent_with_payment → registered | failed`, `not_required` для не-RUB.
  Подробно: [payment-flow.md](payment-flow.md).
* **Резерв** — `active → consumed` (отгрузка) | `released` (отмена) | `expired` (не оплачен вовремя).
* **Возврат товара** — `requested → approved → received → refunded`, или `rejected` / `cancelled`.
* **Запрос субъекта ПДн** — `received → in_progress → completed | rejected`, срок ответа — 10 рабочих дней.
* **Товар** — `draft → published ⇄ hidden → archived`. Опубликовать можно только товар с названием, активными вариантами и ценой
  хотя бы в одной валюте включённого рынка (иначе `409 not_publishable` со списком проблем).

## Фоновые задачи (Celery beat)

| Задача | Период | Что делает |
|---|---|---|
| `skos.dispatch_notifications` | 30 с | Отправляет письма из outbox (`FOR UPDATE SKIP LOCKED`, повторы с backoff) |
| `skos.expire_reservations` | 60 с | Отменяет неоплаченные онлайн-заказы с истёкшим резервом, возвращает товар в продажу |
| `skos.sync_pending_payments` | 5 мин | Опрашивает провайдера по «зависшим» платежам (на случай потерянного webhook) |
| `skos.apply_retention` | ежедневно 00:30 UTC | Удаляет/обезличивает данные по истечении сроков хранения |

Письма не отправляются внутри HTTP-запроса: сервис пишет строку в `notifications` в той же транзакции, что и
бизнес-изменение (transactional outbox), — письмо не потеряется и не уйдёт, если транзакция откатилась.

## Рынки и языки

`RU` (RUB) и `TM` (TMT), язык `ru` и `tk`. Рынок выбирается `?market=` или `X-Market`, язык — `?locale=` или
`Accept-Language`. Переводы хранятся в JSONB `translations` с откатом на русский. Цена товара на рынке —
`variant_prices` → `product_prices`; если цены в валюте рынка нет, товар на этом рынке не продаётся.
