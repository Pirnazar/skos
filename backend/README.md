# SKOS — backend интернет-магазина

REST API интернет-магазина мужской одежды **SKOS** для существующего Next.js-фронтенда (`../frontend`) и будущей
админ-панели. Модульный монолит: FastAPI · Python 3.12 · PostgreSQL 16 · SQLAlchemy 2 (async) · Alembic ·
Pydantic v2 · Redis · Celery · S3 (MinIO локально) · Docker Compose · Nginx (production).

| Что | Где |
|---|---|
| Swagger UI / ReDoc | http://localhost:8000/docs · /redoc |
| OpenAPI JSON | http://localhost:8000/api/v1/openapi.json |
| Mailpit (все исходящие письма в dev) | http://localhost:8025 |
| MinIO console (только dev) | http://localhost:9001 |

Порты по умолчанию; если они заняты, задайте `SKOS_*_PORT` в `.env` (см. `.env.example`).

## Быстрый старт

```bash
cd backend
docker compose up -d --build        # Postgres, Redis, MinIO, Mailpit, migrate, api, worker, scheduler
docker compose exec api python -m scripts.create_admin    # первый super_admin (пароль вводится интерактивно)
docker compose exec api python -m scripts.seed_demo       # демо-каталог, контент, демо-заказы (только dev)
```

`migrate` применяет миграции при каждом старте. Проверка: `curl http://localhost:8000/health/ready` →
`{"status":"ok","checks":{"database":"ok","redis":"ok"}}`.

Сквозная проверка основного сценария (каталог → корзина → гостевой заказ → идемпотентный повтор → оплата mock):

```bash
docker compose exec api python -m scripts.smoke_test
```

Те же действия доступны через `make` (`make help`): `up`, `seed`, `admin`, `test`, `lint`, `openapi`, `backup`…

## Тесты и качество

```bash
docker compose exec api python -m pytest -q      # реальная PostgreSQL (БД skos_test пересоздаётся при каждом запуске)
docker compose exec api ruff check app tests scripts
docker compose exec api ruff format --check app tests scripts
```

Тесты покрывают: auth и ротацию refresh-токенов, RBAC и запрет самоповышения прав, каталог/поиск/фасеты,
корзину и checkout, идемпотентность и гонки (последняя единица товара продаётся один раз, дубли submit → один
заказ, лимит промокода под конкуренцией), webhooks (подпись, дубли, несовпадение суммы), state machine заказа,
возвраты и частичные возвраты денег, маркировку, медиа, ПДн (согласия, выгрузка, обезличивание, маскирование,
журнал доступа), заголовки безопасности, rate limiting, OpenAPI и обратимость миграций.

## Структура

```
app/
  core/          настройки, ошибки, безопасность (JWT, Argon2id), middleware, rate limit, рынки, шифрование
  db/            Base, сессии, общие типы
  modules/       доменные модули: catalog, inventory, cart, checkout, orders, payments, shipping, promotions,
                 content, media, users, auth, admin (RBAC, аудит), returns, compliance, notifications, analytics
  integrations/  платёжные провайдеры (ЮKassa, Т-Банк, mock), доставка, S3, e-mail, SMS
  api/           сборка роутеров /public, /customer, /admin, /webhooks (+ алиасы для фронтенда)
  workers/       Celery: outbox уведомлений, истечение резервов, синхронизация платежей, сроки хранения ПДн
alembic/         миграции
scripts/         create_admin, seed_demo, smoke_test, export_openapi, generate_keys, backup.sh, restore.sh
deploy/nginx/    конфигурация reverse proxy для production
docs/            документация (см. ниже)
tests/           pytest + HTTPX
```

## Документация

| Документ | Содержание |
|---|---|
| [docs/architecture.md](docs/architecture.md) | Модули, слои, ER-диаграмма, бизнес-состояния, фоновые задачи |
| [docs/database.md](docs/database.md) | Таблицы, ограничения, индексы, миграции |
| [docs/api.md](docs/api.md) | Соглашения API, аутентификация, ошибки, перечень endpoints |
| [docs/frontend-integration.md](docs/frontend-integration.md) | Подключение существующего Next.js-фронтенда |
| [docs/admin-integration.md](docs/admin-integration.md) | Как строить админ-панель на этом API |
| [docs/payment-flow.md](docs/payment-flow.md) | Онлайн-оплата, webhooks, возвраты, фискализация |
| [docs/order-lifecycle.md](docs/order-lifecycle.md) | Статусы заказа, резервы, возвраты товара |
| [docs/deployment.md](docs/deployment.md) | Production-развёртывание, бэкапы, обновления |
| [docs/security.md](docs/security.md) | Модель угроз и меры защиты |
| [docs/legal-readiness.md](docs/legal-readiness.md) | Юридические механизмы и открытые вопросы перед запуском |
| [../docs/virtual-wardrobe.md](../docs/virtual-wardrobe.md) | Виртуальная примерочная: образы, AI-примерка (FASHN), приватность, API |

## Что не подключено (честно)

Код интеграций есть, но **без договоров и ключей они выключены**, а API отвечает `isAvailable: false`:
ЮKassa и Т-Банк (требуют проверки в песочнице), СДЭК / Почта России / Boxberry (только ручные тарифы),
SMS-провайдер (вход по SMS отвечает `501`), «Честный знак» (учёт кодов есть, обмена с ГИС МТ нет),
онлайн-касса/ОФД (чеки формируются и ждут отправки), AI-примерка FASHN (без `FASHN_API_KEY` — «временно
недоступна», сборка образов работает). Mock-оплата и mock-примерка работают только при `APP_ENV=development|test`.
Подробности — в [docs/legal-readiness.md](docs/legal-readiness.md) и `GET /api/v1/admin/integrations`.

## Реальные товары SKOS с Wildberries

Сохранён снимок всех 337 карточек бренда от 10 октября 2026 года, с описаниями,
характеристиками, размерами и ценами RUB. Для заполнения новой базы:

```bash
docker compose exec -T api python -m scripts.fetch_wildberries
docker compose exec -T api python -m scripts.import_wildberries --apply --hide-demo
```

Импорт загружает до трёх фото на карточку в собственное S3-хранилище и не создаёт
дубликаты при повторном запуске. Цены TMT и остатки собственного склада нужно
заполнить в админке. Подробности: [data/wildberries/README.md](data/wildberries/README.md).
