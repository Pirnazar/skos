# Оплата, возвраты денег, фискализация

## Провайдеры

| Код | Статус | Аутентификация webhook | Примечание |
|---|---|---|---|
| `yookassa` | Код готов, **требует проверки в песочнице** | IP-allowlist ЮKassa + повторный запрос платежа через API (`GET /v3/payments/{id}`) | Нужны договор, `YOOKASSA_SHOP_ID`, `YOOKASSA_SECRET_KEY` |
| `tbank` | Код готов, **требует проверки в песочнице** | Поле `Token` (SHA-256 по документированному алгоритму, сравнение за постоянное время) + повторный запрос `GetState` | Нужны договор, `TBANK_TERMINAL_KEY`, `TBANK_PASSWORD` |
| `mock` | Только `APP_ENV=development\|test` и `PAYMENT_MOCK_ENABLED=true` | HMAC-SHA256 подпись `X-Mock-Signature` | В production включение mock **запрещено** настройками (приложение не стартует) |
| `offline` | Оплата при получении (наличные/карта курьеру) | — | Отмечается сотрудником: `POST /admin/orders/{id}/mark-paid` |

Провайдер без ключей считается неподключённым: способ оплаты отдаётся с `isAvailable: false` и причиной
«Платёжный сервис не подключён», оформление с ним отклоняется (`fieldErrors.paymentMethodId = ["payment"]`).
Статусы интеграций — `GET /admin/integrations`.

## Онлайн-оплата

```mermaid
sequenceDiagram
    participant B as Покупатель
    participant F as Frontend (BFF)
    participant A as SKOS API
    participant P as Провайдер
    B->>F: Оформить заказ
    F->>A: POST /public/orders (Idempotency-Key)
    A->>A: цены, промо, резерв остатков (TTL 30 мин), заказ pending_payment
    A->>P: создать платёж (сумма заказа, idempotence key, metadata.order_id)
    P-->>A: payment id, confirmation_url
    A-->>F: 201 {order, orderToken, payment.redirectUrl}
    F-->>B: redirect на страницу оплаты
    B->>P: оплачивает
    P->>A: webhook (уведомление)
    A->>A: аутентификация, дедупликация (payment_events)
    A->>P: запросить платёж по id (авторитетный статус)
    A->>A: сверка суммы, валюты, id заказа и платежа → paid, резерв закреплён
    P-->>B: возврат на PAYMENT_RETURN_URL
    B->>F: /order/success
    F->>A: GET /public/orders/{id} (X-Order-Token) → paymentStatus
```

**Правила:**
1. **Возврат покупателя со страницы оплаты ничего не меняет.** Оплаченным заказ делает только подтверждённое
   провайдером событие (webhook + повторный запрос к API провайдера). Тест
   `test_redirect_alone_does_not_mark_paid_webhook_does`.
2. **Сверка.** Если сумма, валюта, id платежа или заказа не совпадают — платёж **не применяется**, заказ
   помечается `requiresAttention` с причиной, событие пишется в аудит (категория security).
3. **Идемпотентность.** Повторный webhook с тем же ключом дедупликации (`payment_events (provider, dedupe_key)`)
   возвращает `200` без повторной обработки. Если API провайдера недоступно при проверке, отвечаем `502`, и
   провайдер повторит уведомление.
4. **Один живой платёж на заказ** (частичный уникальный индекс). Повторный `POST /orders/{id}/payment` возвращает
   существующую ссылку, для оплаченного заказа — `409`.
5. **Успешный платёж не откатывается** устаревшим уведомлением (`ignored_final`).
6. **Потерянный webhook.** Задача `skos.sync_pending_payments` каждые 5 минут запрашивает статус «зависших»
   платежей у провайдера.
7. **Истечение резерва.** Неоплаченный заказ отменяется через `RESERVATION_TTL_MINUTES` (30), товар возвращается
   в продажу, незавершённый платёж отменяется у провайдера. Если оплата всё же пришла позже — заказ
   восстанавливается, если товар ещё есть; иначе помечается `requiresAttention` для ручного возврата денег.

## Оплата при получении

Заказ создаётся в статусе `pending_confirmation` с `paymentStatus: awaiting_on_delivery`, резерв держится
`OFFLINE_ORDER_RESERVATION_HOURS` (72 ч) до подтверждения менеджером. После получения денег курьером/в пункте —
`POST /admin/orders/{id}/mark-paid` (повторный вызов → `409`).

## Возврат денег

`POST /admin/orders/{id}/refunds {amount, reason}` + `Idempotency-Key` (право `refunds.create`):

* строка платежа блокируется (`FOR UPDATE`) — параллельные возвраты не превысят оплаченную сумму;
* сумма ≤ `amount − refunded_amount`, иначе `409 refund_exceeds_captured`;
* ключ идемпотентности передаётся провайдеру; повтор запроса возвращает тот же возврат;
* `paymentStatus` → `partially_refunded` / `refunded`;
* создаётся чек «возврат прихода».

Отмена оплаченного заказа (`transitions {to: "cancelled"}`) автоматически оформляет полный возврат денег.
Возврат по заявке на возврат товара — `POST /admin/returns/{id}/refund`, только после приёмки товара
(см. [order-lifecycle.md](order-lifecycle.md#возврат-товара)).

## Фискализация (54-ФЗ)

Backend формирует и хранит данные чеков (`fiscal_receipts`), но **регистрирует их онлайн-касса**, которую нужно
подключить отдельно (фискальный сервис эквайера или собственная касса + ОФД).

| Момент | Тип чека | Признак расчёта | Позиции |
|---|---|---|---|
| Онлайн-оплата | приход (`income`) | предоплата 100% (`full_prepayment`) | товары и доставка |
| Передача товара покупателю (отгрузка) | приход | полный расчёт (`full_payment`, зачёт предоплаты) | для маркируемых товаров — **с кодами маркировки** |
| Возврат денег | возврат прихода (`income_return`) | — | возвращаемые позиции |

Статусы чека: `sent_with_payment` (передан в ЮKassa вместе с платежом при `YOOKASSA_SEND_RECEIPT=true`),
`pending` (касса не подключена — ждёт отправки), `registered`, `failed`, `not_required` (расчёты не в рублях:
рынок TM). Чек-лист готовности (`/admin/compliance/readiness`) показывает число неотправленных чеков.

Ставка НДС: для товаров — `products.vat_code`, для доставки — `MerchantLegalProfile.default_vat_code`
(по умолчанию `none`, «без НДС»). **Ставки должен определить бухгалтер по системе налогообложения продавца.**

## Перед подключением реального провайдера

1. Договор с эквайером; ключи только в `.env.production` на сервере.
2. Способ оплаты `online` в админке: `provider = yookassa | tbank`.
3. Адрес webhook в личном кабинете провайдера: `https://api.<домен>/api/v1/webhooks/payments/yookassa`
   (или `/tbank`).
4. Прогон в песочнице провайдера: успешная оплата, отказ, отмена, повторное уведомление, частичный и полный
   возврат, истечение резерва. После этого — `PUT /admin/settings/launch_checklist
   {"paymentsSandboxVerified": true, "paymentsSandboxVerifiedBy": "…"}`.
5. Онлайн-касса и чеки — по решению бухгалтера (см. [legal-readiness.md](legal-readiness.md)).
