# База данных

PostgreSQL 16, схема `public`. Расширение `pg_trgm` (нечёткий поиск). Все первичные ключи — UUID, время —
`timestamptz` (UTC), деньги — `BIGINT` в минорных единицах + `currency CHAR(3)`. Имена ограничений задаются
соглашением (`pk_`, `fk_`, `uq_`, `ix_`, `ck_`) — миграции детерминированы.

## Миграции

| Ревизия | Содержание |
|---|---|
| `0001_initial` | Вся схема: 61 таблица, ограничения, индексы, последовательности `order_number_seq` / `return_number_seq`, сгенерированный столбец `products.search_vector` + GIN-индексы, `pg_trgm` |
| `0002_reference_data` | Роли и права RBAC (снимок `app/modules/auth/permissions.py`), склад по умолчанию, настройки магазина по умолчанию, пустой профиль продавца (`entity_type = unknown`, не подтверждён) |

```bash
docker compose exec api alembic upgrade head        # применить
docker compose exec api alembic downgrade -1        # откатить одну
docker compose exec api alembic check               # модели совпадают со схемой
docker compose exec api alembic revision --autogenerate -m "..."   # новая миграция (проверяйте вручную)
```

Тест `test_migrations_upgrade_downgrade_roundtrip` прогоняет `upgrade head → downgrade base → upgrade head →
check` на отдельной БД. Тест RBAC сверяет таблицы `permissions`/`role_permissions` с каталогом в коде: изменение
прав требует новой миграции.

## Таблицы по доменам

| Домен | Таблицы |
|---|---|
| Каталог | `products`, `product_variants`, `product_prices`, `variant_prices`, `product_images`, `categories`, `collections`, `product_collections`, `colors`, `sizes`, `materials`, `product_types`, `size_guides` |
| Склад | `warehouses`, `inventory`, `inventory_reservations`, `inventory_movements` |
| Корзина и заказы | `carts`, `cart_items`, `idempotency_records`, `orders`, `order_items`, `order_status_history`, `order_notes` |
| Платежи | `payment_methods`, `payments`, `payment_events`, `refunds`, `fiscal_receipts` |
| Доставка | `shipping_methods`, `shipments`, `shipment_tracking_events` |
| Промо | `promotions`, `promotion_products`, `promotion_categories`, `promotion_redemptions` |
| Контент и медиа | `banners`, `home_blocks`, `content_pages`, `faq_items`, `store_settings`, `media_files` |
| Пользователи | `users`, `customer_profiles`, `addresses`, `favorites`, `user_sessions`, `user_action_tokens`, `roles`, `permissions`, `user_roles`, `role_permissions` |
| Возвраты | `returns`, `return_items` |
| Право и аудит | `customer_consents`, `legal_documents`, `data_subject_requests`, `merchant_legal_profiles`, `marking_codes`, `audit_logs` |
| Уведомления | `notifications` (outbox) |

## Инварианты, которые держит сама БД

Бизнес-правила продублированы ограничениями — ошибка в коде не может привести к некорректным данным.

**Склад**
* `inventory`: `on_hand >= 0`, `reserved >= 0`, `reserved <= on_hand` — перепродажа невозможна даже при ошибке
  в сервисе. Уникальность `(variant_id, warehouse_id)`.
* Резерв выполняется `SELECT … FOR UPDATE` по строкам `inventory` в порядке `variant_id` (без взаимных
  блокировок); каждое изменение пишется в `inventory_movements`.

**Заказы и идемпотентность**
* `orders`: `total_amount >= 0`, `0 <= discount_amount <= subtotal_amount`; номер уникален.
* `order_items` — **снимок**: название, SKU, цвет, размер, цена, скидка на момент заказа; правки каталога
  на заказ не влияют.
* `idempotency_records (scope, key)` unique — запись вставляется в той же транзакции, что и заказ; параллельные
  дубли сериализуются уникальным индексом.

**Платежи**
* `payments`: частичный уникальный индекс `uq_payments_one_active_per_order` — не более одного живого
  (`pending | waiting_for_capture | succeeded`) платежа на заказ. `refunded_amount <= amount`;
  `(provider, provider_payment_id)` unique.
* `payment_events (provider, dedupe_key)` unique — повторный webhook не обрабатывается дважды.
* `refunds.idempotency_key` unique.

**Промокоды**
* `promotions`: `usage_count <= usage_limit`; корректность значения (процент 1–100 или фикс > 0 с валютой).
* `promotion_redemptions.order_id` unique.

**Прочее**
* `product_prices` / `variant_prices`: `amount >= 0`, `compare_at_amount > amount` («старая цена» всегда выше).
* Один адрес по умолчанию на пользователя, одна текущая версия каждого юридического документа, один активный
  профиль продавца — частичные уникальные индексы.
* Статусы — `CHECK (status IN (...))` по перечислениям из кода.
* Платежи, возвраты денег, возвраты товара и фискальные чеки ссылаются на заказ с `ON DELETE RESTRICT`:
  заказ с финансовой историей удалить нельзя. `order_items.product_id` — `SET NULL` (снимок остаётся). Товар с историей заказов
  архивируется, а не удаляется.

## Поиск

`products.search_vector` — `GENERATED ALWAYS AS (...) STORED`:
* конфигурация `russian` (стемминг) для названия, описания, ключевых слов;
* `simple` для SKU, туркменского названия и производных ключевых слов (категория, тип, материал, цвета).

Запрос строится как префиксный `tsquery` (подсказки по мере ввода), плюс `pg_trgm similarity` для опечаток.
Индексы: GIN по `search_vector`, GIN trigram по `name`.

## Персональные данные в БД

* Пароли — Argon2id; refresh-токены, токены корзины/заказа, токены сброса пароля — только SHA-256 хеши.
* Журнал согласий хранит ключ субъекта в виде хеша; IP и User-Agent — для доказательства согласия.
* Коды маркировки — в отдельной таблице, никогда не попадают в публичные DTO.
* Обезличивание покупателя заменяет e-mail на `…@anonymized.invalid`, очищает имя/телефон/адреса в профиле и
  (при `includeOrders`) в заказах; финансовые суммы сохраняются для бухгалтерии.

## Резервное копирование

`scripts/backup.sh` (pg_dump custom format) и `scripts/restore.sh` — см. [deployment.md](deployment.md#резервное-копирование).
