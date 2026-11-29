# Жизненный цикл заказа

У заказа три независимых измерения:

| Поле | Значения |
|---|---|
| `lifecycleStatus` (основной) | `pending_payment`, `pending_confirmation`, `paid`, `processing`, `packed`, `shipped`, `delivered`, `completed`, `cancelled`, `return_requested`, `returned` |
| `paymentStatus` | `pending`, `awaiting_on_delivery`, `paid`, `partially_refunded`, `refunded`, `cancelled`, `failed` |
| `fulfillmentStatus` | `unfulfilled`, `packed`, `shipped`, `delivered`, `partially_returned`, `returned`, `cancelled` |

Для витрины есть упрощённый `status` из контракта фронтенда: `pending_confirmation` (ожидает оплаты или
подтверждения) · `confirmed` · `cancelled` · `failed`.

## State machine

```mermaid
stateDiagram-v2
    [*] --> pending_payment: онлайн-оплата
    [*] --> pending_confirmation: оплата при получении
    pending_payment --> paid: webhook (только система)
    pending_payment --> cancelled: истёк резерв / отмена
    pending_confirmation --> processing: менеджер подтвердил
    pending_confirmation --> cancelled
    paid --> processing
    paid --> cancelled: + автоматический возврат денег
    processing --> packed
    processing --> cancelled
    packed --> shipped: списание со склада, чек «полный расчёт»
    packed --> processing
    packed --> cancelled
    shipped --> delivered
    delivered --> completed
    delivered --> return_requested: заявка на возврат (только система)
    completed --> return_requested
    return_requested --> returned: всё возвращено
    return_requested --> completed: возврат частичный/отклонён
    cancelled --> [*]
    returned --> [*]
```

Любой переход вне таблицы `app/modules/orders/state.py` → `409 invalid_transition`. Цели `paid`,
`return_requested`, `returned` выставляет только система (`409 system_only_transition` при попытке вручную).
Админка получает список допустимых переходов в `allowedTransitions`. Каждое изменение записывается в
`order_status_history` (кто — система/покупатель/администратор/провайдер, когда, комментарий) и в журнал аудита.

## Побочные эффекты переходов

| Переход | Что происходит |
|---|---|
| Создание | Снимок позиций и цен; резерв остатков (`FOR UPDATE`); погашение промокода; согласия с версиями документов; письмо покупателю |
| → `paid` | Резерв закрепляется (без срока); чек «предоплата 100%»; письмо |
| `pending_confirmation → processing` | Резерв закрепляется (без срока) |
| → `packed` | `fulfillmentStatus = packed` |
| → `shipped` | Проверка кодов маркировки (для маркируемых товаров — обязательны); **списание со склада** (резерв `consumed`, движение `sale`); коды → `sold`; чек «полный расчёт» с кодами; отправление `in_transit`; письмо |
| → `delivered` | Дата получения (от неё считается срок возврата); письмо |
| → `cancelled` | Резерв снимается (товар снова в продаже); промокод освобождается; коды маркировки возвращаются; незавершённый онлайн-платёж отменяется у провайдера; оплаченный заказ — **полный возврат денег**; письмо |

Покупатель может отменить заказ сам только в статусах `pending_payment` и `pending_confirmation`; дальше —
`409 cancel_not_allowed` («обратитесь в поддержку»).

## Резервы

* Онлайн-оплата: резерв на `RESERVATION_TTL_MINUTES` (30 мин). Задача `skos.expire_reservations` (раз в минуту)
  отменяет просроченные неоплаченные заказы: резерв `expired`, `paymentStatus = cancelled`.
* Оплата при получении: резерв на `OFFLINE_ORDER_RESERVATION_HOURS` (72 ч) до подтверждения менеджером.
* Доступно к продаже = `on_hand − reserved`; база данных гарантирует `reserved ≤ on_hand`.
* Поздняя оплата после истечения резерва: заказ восстанавливается, если товар ещё есть, иначе — `requiresAttention`
  и ручной возврат денег.

## Возврат товара

```mermaid
stateDiagram-v2
    [*] --> requested: покупатель (или поддержка от его имени)
    requested --> approved
    requested --> rejected: с обязательным комментарием
    requested --> cancelled: покупатель отозвал
    approved --> received: товар принят, состояние позиций
    received --> refunded: деньги возвращены
```

* Заявка — только по заказу в статусе `delivered`/`completed`/`return_requested` и в пределах срока
  (`returns_policy.windowDays` в настройках, по умолчанию `RETURN_WINDOW_DAYS = 7` дней с даты получения),
  иначе `409 return_window_expired`. Количество — не больше полученного минус уже заявленное.
* Заказ переходит в `return_requested`.
* `receive`: позиции в состоянии `resellable` возвращаются на склад (движение `return_restock`), `damaged` — нет.
* `refund`: **только после получения товара** (`409` раньше). Сумма = оплаченная цена возвращаемых позиций
  (с учётом скидки), доставка — по флагу `refundShipping`. Повтор запроса не создаёт второй возврат денег.
  Для оплаты при получении возврат фиксируется как ручной (деньги возвращает магазин), онлайн — через провайдера.
* После закрытия всех заявок заказ → `returned` (вернули всё) или `completed`; `fulfillmentStatus` →
  `returned` / `partially_returned`; `paymentStatus` → `refunded` / `partially_refunded`.

> Срок и условия возврата одежды надлежащего качества (ст. 25 Закона о защите прав потребителей, правила
> дистанционной торговли) должен подтвердить юрист — настройка `returns_policy.requiresLegalReview = true` по
> умолчанию. См. [legal-readiness.md](legal-readiness.md).

## Уведомления

Письма ставятся в outbox в той же транзакции: заказ создан, оплачен, в обработке, отправлен, доставлен,
отменён, возврат денег, статус заявки на возврат. Отправляет worker (`skos.dispatch_notifications`), до 5 попыток с экспоненциальной
паузой. SMS не отправляются (провайдер не подключён).
