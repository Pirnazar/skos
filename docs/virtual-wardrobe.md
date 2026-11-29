# SKOS Virtual Wardrobe — виртуальная примерочная

Модуль внутри существующего магазина: собирать образы из **реальных вариантов каталога**, сохранять их,
добавлять образ в корзину и примерять вещь на своё фото через AI-провайдера. Отдельной витрины или копии
каталога нет: цены, остатки, размеры и фото берутся из тех же таблиц, что и карточка товара.

| Что | Где |
|---|---|
| Страница | `/{ru,tk}/virtual-wardrobe` (+ `?product=<id>&color=<colorId>` из карточки товара) |
| Backend-модуль | `backend/app/modules/wardrobe/` (модели, сервис, provider adapter, роутеры) |
| Миграция | `backend/alembic/versions/0003_virtual_wardrobe.py` (только новые таблицы, обратимая) |
| Celery | `skos.run_try_on` (задача примерки), `skos.expire_try_on_data` (каждые 15 мин) |
| BFF | `frontend/src/app/api/virtual-wardrobe/[...path]` → `features/virtual-wardrobe/server.ts` |
| Вход покупателя | `frontend/src/app/api/auth/[action]` (httpOnly cookie), страницы `/account/login`, `/account/register` |
| UI | `frontend/src/components/virtual-wardrobe/*`, тексты ru/tk — `features/virtual-wardrobe/i18n.ts` |
| Админка | раздел «Примерочная» (`/admin/virtual-wardrobe`): настройки и статистика |
| Тесты | `backend/tests/test_virtual_wardrobe.py`, `frontend/src/**/(outfit|try-on-machine|looks-store|server).test.ts`, `frontend/e2e/virtual-wardrobe.spec.ts` |

## Что реализовано (MVP) и чего нет

* **Сборка образа** (P0): верх + низ + верхняя одежда, а также роль **«Комплекты»** (костюмы и спортивные
  костюмы — в реальном каталоге SKOS это ~половина товаров) — комплект занимает верх и низ сразу. Цвет и размер —
  только существующие варианты; недоступные размеры заблокированы. Итог — живые цены рынка.
* **Превью**: схематичный 2D-манекен, окрашенный в цвета выбранных SKU, с явной меткой
  «Схематичное превью · не AI». Одежда **никогда** не «накладывается» на фото покупателя без готового результата AI.
* **Корзина**: «Добавить образ в корзину» кладёт выбранные `variantId` в существующий стор корзины;
  дальше работает обычная валидация корзины и checkout.
* **Образы**: гость — в `localStorage` (только ID вариантов, версия схемы 1); после входа образы автоматически
  переносятся в аккаунт (идемпотентно по `clientRef`) и удаляются из браузера. В аккаунте — имя, варианты, дата,
  превью результата примерки (если результат ещё хранится).
* **AI-примерка** (P1): фото → согласие → загрузка → `pending` → `processing` → `completed | failed`,
  повтор, удаление, сравнение «до/после». Без ключа/при выключенной функции — честное
  «AI-примерка временно недоступна», сборка образов работает.
* **Админка** (P2): включение, провайдер, модель, лимиты, хранение, роли категорий; статистика и конверсия.
* **Не реализовано и не показывается как готовое** (P3): AR Mirror и 3D-аватар — только флаги
  `arMirrorEnabled` / `avatar3dEnabled` в настройках. Подбор размера по фото **не делается и не обещается**.

## Архитектура и поток

```mermaid
sequenceDiagram
  autonumber
  participant B as Браузер
  participant N as Next.js BFF (/api)
  participant A as FastAPI (/api/v1)
  participant DB as PostgreSQL
  participant S3 as Приватный бакет
  participant W as Celery worker
  participant F as FASHN API
  B->>B: проверка типа/размера, поворот EXIF, перекодирование (EXIF/GPS удаляются)
  B->>N: POST /api/virtual-wardrobe/consent (X-SKOS-Request)
  N->>A: POST /customer/virtual-wardrobe/consent (Bearer из httpOnly cookie)
  B->>N: POST …/assets (multipart)
  N->>A: POST /customer/virtual-wardrobe/assets
  A->>A: Pillow: реальный формат, размеры, повторное перекодирование в JPEG
  A->>S3: put_private (Cache-Control: private, no-store)
  B->>N: POST …/try-ons (Idempotency-Key)
  N->>A: POST /customer/virtual-wardrobe/try-ons
  A->>DB: проверки: согласие → доступность → владелец фото → вариант/категория → квоты; job=pending
  A-->>W: send_task skos.run_try_on(job_id)
  W->>DB: advisory lock: свободный слот? → processing (иначе retry через 5 с)
  W->>S3: фото покупателя + фото варианта нужного цвета
  W->>F: POST /v1/run {model_name:"tryon-v1.6", inputs:{… data URI …, return_base64:true}}
  F-->>W: {id}
  loop backoff 1→5 с, дедлайн 180 с
    W->>F: GET /v1/status/{id}
  end
  W->>S3: результат (перекодирован, без метаданных)
  W->>DB: completed (или failed + код, возврат квоты)
  B->>N: GET …/try-ons/{id} (опрос 1.5→5 с, до 4 мин)
  N-->>B: статус + ссылки /api/virtual-wardrobe/files/{id}?exp&sig (10 мин)
```

**Почему так.** Backend уже FastAPI + PostgreSQL + Redis/Celery + S3 — новая инфраструктура не нужна.
Генерация асинхронная: HTTP-запрос покупателя только создаёт задачу; провайдер опрашивается в воркере.
`provider_job_id` сохраняется сразу после `run`, поэтому повторная доставка задачи (acks_late) продолжает опрос,
а не оплачивает генерацию второй раз. Конкурентность ограничена `maxConcurrentJobs` под PostgreSQL advisory lock.

### Provider adapter

`VirtualTryOnProvider` (`providers/base.py`): `unavailable_reason()`, `submit(TryOnInput) → provider_job_id`,
`status(id) → running | completed(image) | failed(code)`. Коды ошибок нейтральны к провайдеру.

* `MockTryOnProvider` — локальный; «результат» — обесцвеченное фото покупателя, фото вещи рядом и полосы
  `SKOS MOCK RESULT – NOT AI`; в UI — метка «Демо-результат: изображение не сгенерировано AI».
  Вне `APP_ENV=development|test` mock сообщает `mock_provider_disabled` — демо-картинки не дойдут до покупателей.
* `FashnProvider` — FASHN API (сверено с документацией 24.10.2026):
  * `tryon-v1.6`: `model_image`, `garment_image`, `category` (`tops | bottoms | one-pieces | auto`), `mode`
    (`performance | balanced | quality`), `garment_photo_type`, `num_samples`, `output_format`, `return_base64`.
    **Категории `outerwear` нет**: куртки/пиджаки отправляются как `tops`; комплекты — `auto`.
  * `tryon-max` (опция в настройках): другая схема — `product_image`, `model_image`, `generation_mode`
    (`fast | balanced | quality`), `resolution` (`1k | 2k | 4k`), `num_images`. Схемы собираются разными функциями
    (`build_v16_inputs` / `build_max_inputs`), тест проверяет, что поля не смешиваются.
  * Статусы: `starting | in_queue | processing` → running; `completed` → `output[0]`; `failed | canceled` →
    `error.name`: `ContentModerationError→moderation_failed`, `PoseError→pose_not_detected`,
    `ImageLoadError→image_load_error`, `InputValidationError→invalid_input`,
    `ThirdPartyError|UnavailableError→provider_unavailable`, `PipelineError→provider_error`.
  * HTTP: 401 → `provider_not_configured`; 429 `OutOfCredits` → `provider_out_of_credits`;
    429 `RateLimitExceeded|ConcurrencyLimitExceeded` → повтор с backoff; 5xx → повтор; 400 → `invalid_input`.
  * `return_base64: true` — FASHN держит base64-результат 60 минут вместо CDN-копии на 72 часа.
  * Лимиты FASHN по умолчанию: `/v1/run` 50 запросов/60 с, `/v1/status` 50/10 с, 6 одновременных предсказаний.

Ошибки, в которых нет вины покупателя (провайдер недоступен, таймаут, нет кредитов), **не списывают** дневную квоту.

## Данные

| Таблица | Назначение |
|---|---|
| `wardrobe_looks` | `user_id`, `name`, `preview_asset_id?`, `client_ref?` (гостевой ID для идемпотентной синхронизации) |
| `wardrobe_look_items` | PK (`look_id`, `role`), `variant_id` → `product_variants` (каскад при удалении варианта) |
| `try_on_assets` | приватные файлы: `kind` original/result, `storage_key`, размеры, `expires_at` |
| `try_on_jobs` | `status`, `provider`, `model_name`, `variant_id`, `role`, `category`, `original/result_asset_id`, `provider_job_id`, `error_code`, `credits_used`, `quota_refunded`, `ip_key` (HMAC IP, не сам адрес), `idempotency_key` (уникален на пользователя), `request_fingerprint`, `expires_at` |
| `try_on_consents` | отдельное версионированное согласие: `terms_version`, `granted_at`, `revoked_at`, `user_agent` |
| `store_settings["virtual_wardrobe"]` | настройки (`TryOnSettings`), по умолчанию AI выключена |

Статусы задачи: `pending → processing → completed | failed → expired | deleted` (и `pending → failed | deleted`).
Недопустимые переходы отклоняются (`invalid_status_transition`), в UI — тот же автомат (`try-on-machine.ts`).

## API

Все пути — `/api/v1/…` backend; браузер ходит только в BFF `/api/virtual-wardrobe/<тот же хвост>`.
Ошибки — общий формат `{"error": {"code", "message", "details"?}}`.

| Метод и путь | Доступ | Описание |
|---|---|---|
| `GET /public/virtual-wardrobe/settings` | все | Доступность AI (`tryOn.available`, `reason`, `isDemo`), лимит, форматы, срок хранения, версия согласия, роли |
| `GET /public/virtual-wardrobe/catalog?role=&ids=&page=&page_size=` | все | Реальные товары с `role`, `tryOnAvailable`, `tryOnUnavailableReason`, вариантами и фото по цветам |
| `GET /public/virtual-wardrobe/files/{id}?exp=&sig=` | по подписи | Приватный файл, HMAC-подпись, срок 10 мин, `Cache-Control: private, no-store` |
| `POST /customer/virtual-wardrobe/assets` | покупатель | Загрузка фото (multipart `file`) → `{id, url, width, height, expiresAt}` |
| `DELETE /customer/virtual-wardrobe/assets/{id}` | владелец | Удаляет фото и все результаты из него (409, пока идёт примерка) |
| `GET/POST/DELETE /customer/virtual-wardrobe/consent` | покупатель | Статус / дать (`{termsVersion}`) / отозвать согласие (отзыв удаляет все фото и результаты) |
| `POST /customer/virtual-wardrobe/try-ons` | покупатель | `{assetId, productVariantId}` + заголовок `Idempotency-Key` → 202 `TryOn`. Повтор с тем же ключом → та же задача (`Idempotent-Replayed: true`), с другим телом → 409 |
| `GET /customer/virtual-wardrobe/try-ons` | покупатель | История (20) + `quota {limit, used, remaining}` |
| `GET /customer/virtual-wardrobe/try-ons/{id}` | владелец | Статус и ссылки; чужая задача — 404 |
| `DELETE /customer/virtual-wardrobe/try-ons/{id}` | владелец | Удаляет результат (409, пока `processing`) |
| `GET/POST /customer/virtual-wardrobe/looks`, `PATCH/DELETE …/looks/{id}` | владелец | Образы: `{name, items:[{productVariantId, role}], previewTryOnId?}` |
| `POST /customer/virtual-wardrobe/looks/import` | покупатель | Перенос гостевых образов (`clientRef`), пропавшие варианты пропускаются |
| `GET/PUT /admin/virtual-wardrobe/settings` | `settings.read` / `settings.write` | Настройки + `providerConfigured`, `storageConfigured` (ключ не показывается); изменения в аудит |
| `GET /admin/virtual-wardrobe/stats?days=30` | `analytics.read` | Агрегаты: статусы, ошибки, роли, успешность, время, кредиты, покупатели, образы, конверсия |

Коды ошибок примерки: `consent_required`, `consent_version_mismatch`, `try_on_unavailable` (503, `details.reason`),
`photo_not_found`, `photo_expired`, `variant_not_found`, `category_not_supported`, `demo_image`,
`garment_image_unavailable`, `daily_limit_reached` / `service_limit_reached` / `too_many_active_jobs` (429),
`idempotency_key_required`, `idempotency_key_reused`, `job_in_progress`, загрузка: `file_too_large`,
`unsupported_media_type`, `mime_mismatch`, `invalid_image`, `invalid_dimensions`, `photo_too_small`.

## Настройки (`TryOnSettings`)

| Поле | По умолчанию | Смысл |
|---|---|---|
| `enabled` | `false` | AI-примерка (сборка образов работает всегда) |
| `provider` | `mock` | `mock` (только dev/test) или `fashn` |
| `fashnModel` / `fashnMode` / `fashnMaxResolution` | `tryon-v1.6` / `balanced` / `1k` | Модель и режим; разрешение — только для `tryon-max` |
| `dailyTryOnLimit` | 5 | На покупателя за скользящие 24 ч |
| `dailyIpLimit` | 15 | С одного IP (через `X-Client-IP` от доверенного BFF) |
| `globalDailyLimit` | 200 | Потолок расходов на весь магазин |
| `maxConcurrentJobs` | 2 | Одновременных задач у провайдера (FASHN: до 6) |
| `allowedCategories` | `tops, bottoms, outerwear` | `sets` (костюмы, `category=auto`) включайте после проверки качества на реальных фото |
| `maxUploadBytes` | 8 МиБ | ≤ `MAX_UPLOAD_BYTES` backend (10 МиБ) |
| `retentionDays` | 3 | Срок хранения фото и результатов |
| `consentVersion` | `2026-10-24` | Новая версия = повторное согласие |
| `productTypeRoles` / `categoryRoles` | см. миграцию | Роль по типу товара, затем по категории |
| `arMirrorEnabled` / `avatar3dEnabled` | `false` | Зарезервировано, в MVP не реализовано |

## Подключение ключа и запуск

```bash
# backend/.env (локально) или .env.production
FASHN_API_KEY=fa-…            # только сервер; браузер ключ не видит
S3_PRIVATE_BUCKET=skos-private # бакет БЕЗ публичного доступа (в dev создаётся автоматически)
TRY_ON_EXECUTOR=celery         # inline — только для быстрой локальной отладки
```

1. `cd backend && docker compose up -d --build` и `docker compose exec api alembic upgrade head`
   (сервис `migrate` берёт код из образа — после изменения кода пересоберите образ).
2. В админке → «Примерочная»: `provider = fashn`, `enabled = true`, лимиты. Проверить: `GET /public/virtual-wardrobe/settings`
   → `tryOn.available: true`, `isDemo: false`.
3. Для разработки без ключа: `provider = mock`, `enabled = true` (результаты помечены «не AI»).
4. Витрина: `DATA_SOURCE=api` (в `DATA_SOURCE=mock` сборка образов работает на демо-каталоге, AI и аккаунт недоступны).

## Стоимость (FASHN, на 24.10.2026 — перепроверьте на fashn.ai/pricing)

* Кредит: $0.075 pay-as-you-go (минимум $7.50 = 100 кредитов); подписки — $0.060 (Tier II) и $0.0488 (Tier III).
* `tryon-v1.6`: 1 кредит за изображение → **≈ $0.05–0.075 за примерку**.
* `tryon-max`: 1–5 кредитов (fast 1k = 1 … quality 4k = 5).
* Пример: лимиты по умолчанию (200 примерок/сутки) → максимум ≈ $15/сутки на v1.6 по тарифу pay-as-you-go.
  Неудачные по вине провайдера примерки квоту не списывают, но и кредиты, как правило, не расходуют — сверяйте
  `creditsUsed` в статистике (заголовок `x-fashn-credits-used`) с биллингом FASHN.

## Приватность и безопасность — чек-лист

- [x] Ключ FASHN только в backend/worker; BFF не проксирует запросы к FASHN; браузер видит лишь свой BFF.
- [x] Согласие отдельное, версионированное, запрашивается **до** загрузки фото; галочка по умолчанию снята; текст
      объясняет внешнюю передачу (FASHN, возможна обработка за пределами РФ), срок хранения и отзыв.
- [x] Отзыв согласия удаляет все фото и результаты; удаление аккаунта (152-ФЗ) стирает файлы, образы и согласия;
      выгрузка данных субъекта включает раздел `virtualWardrobe` (без самих изображений).
- [x] Фото: проверка типа по сигнатуре на устройстве, перекодирование на устройстве (EXIF/GPS не уходят с телефона),
      на сервере — Pillow-проверка формата и размеров, защита от decompression bomb, повторное перекодирование.
- [x] Пропорции сохраняются: уменьшаются только снимки > 2048 px по длинной стороне, превью — `object-contain`.
- [x] Хранение — отдельный приватный бакет; доступ только по HMAC-подписанной ссылке на 10 минут; файлы не идут
      через оптимизатор изображений Next.js и не кэшируются (`private, no-store`).
- [x] Фото/результаты привязаны к пользователю; чужие задачи/фото/образы — 404; админка видит только агрегаты.
- [x] Сроки хранения: `retentionDays` (по умолчанию 3), задача `skos.expire_try_on_data` каждые 15 минут.
- [x] В логах нет фото, base64, URL файлов, подписей и токенов — только ID задачи, статусы и имена ошибок.
- [x] Квоты на пользователя, IP и магазин; лимиты частоты загрузок и запусков; CSRF-защита BFF (Origin + заголовок).
- [ ] **До запуска для аудитории РФ — юрист**: применимость 152-ФЗ к фото (в т.ч. как возможных биометрических ПДн),
      трансграничная передача (уведомление РКН, оценка страны получателя), требование локализации
      (первичная запись ПДн граждан РФ в базы на территории РФ), договор/поручение обработки с FASHN.
      Сторонний AI API **не** становится соответствующим требованиям автоматически.
- [ ] Обновить политику конфиденциальности и текст согласия (`consentVersion`) по итогам юридической проверки.
- [ ] Проверить качество FASHN на реальных фото SKOS (особенно `sets` = костюмы, `category=auto`).

## Что осталось для production

* Ключ FASHN, приватный бакет у российского S3-провайдера, юридическая проверка (см. чек-лист).
* `STOREFRONT_API_KEY` на backend = `BACKEND_API_KEY` во фронтенде — иначе лимиты по IP считают адрес BFF.
* Пересборка образов backend (новые зависимости не добавлялись) и `alembic upgrade head`.
* Нативная проверка туркменских текстов (`features/virtual-wardrobe/i18n.ts`, `components/account/auth-form.tsx`).
* Опционально: webhooks FASHN вместо опроса; последовательная примерка нескольких вещей (результат первой как
  `model_image` второй); полноценный личный кабинет (профиль, адреса, заказы — сейчас только вход и образы).
