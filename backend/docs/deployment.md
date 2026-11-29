# Развёртывание

## Где размещать

Персональные данные покупателей — граждан РФ должны записываться, храниться и обновляться в базах данных на
территории РФ (152-ФЗ, ст. 18 ч. 5). Поэтому **PostgreSQL, бэкапы и объектное хранилище** — у российского
провайдера (Yandex Cloud, VK Cloud, Selectel, Timeweb и т. п.). Для рынка TM требования локализации
Туркменистана нужно уточнить у юриста.

Минимальная конфигурация для старта: 1 VPS 2 vCPU / 4 ГБ RAM / 40 ГБ SSD + S3-совместимое хранилище.
Схема та же, что в разработке, без MinIO и Mailpit:

```
Интернет ──443──▶ nginx ──▶ api (uvicorn, 2 воркера) ──▶ postgres, redis      (сеть internal, без выхода наружу)
                             worker, scheduler (Celery) ──▶ SMTP, платёжные API, S3
```

## Первый запуск

```bash
git clone … /opt/skos && cd /opt/skos/backend
cp .env.production.example .env.production && chmod 600 .env.production
# секреты: на рабочей машине `make keys` (dev-стек) — вставьте значения в .env.production
# заполните домены, S3, SMTP; платёжные ключи — только после договора и песочницы

# TLS: скопируйте fullchain.pem и privkey.pem в deploy/certs (или укажите каталог в TLS_CERT_DIR;
#      симлинки certbot из /etc/letsencrypt/live внутри контейнера не разрешатся — копируйте файлы)
# замените api.skos.example в deploy/nginx/conf.d/api.conf

docker compose -f docker-compose.prod.yml --env-file .env.production up -d --build
docker compose -f docker-compose.prod.yml --env-file .env.production exec api python -m scripts.create_admin
```

Что гарантирует конфигурация production (`APP_ENV=production`) — приложение **не запустится**, если:
`SECRET_KEY` короче 32 символов, нет `DATA_ENCRYPTION_KEY`, включён `PAYMENT_MOCK_ENABLED`, `STORAGE_BACKEND=memory`,
`CORS_ALLOW_ORIGINS` содержит `*`, `DEBUG=true`. Dev-маршруты `/api/v1/dev/*` не подключаются; nginx дополнительно
отвечает на них `404`. Swagger отключён (`API_DOCS_ENABLED=false`).

Демо-данные (`seed_demo`) в production **не загружайте**.

## Проверки после запуска

```bash
curl -fsS https://api.<домен>/health/live                         # процесс жив
docker compose -f docker-compose.prod.yml exec api curl -fsS localhost:8000/health/ready   # БД + Redis
```

* `/health/live` — для балансировщика/мониторинга; `/health/ready` доступен только изнутри (`503` при проблеме с
  БД или Redis).
* Логи — JSON в stdout (`docker compose logs`), ротация 5×20 МБ; в логах нет query-строк и тел запросов.
  Каждый запрос имеет `X-Request-ID` (сквозной от nginx).
* Чек-лист запуска: `GET /api/v1/admin/compliance/readiness` и `GET /api/v1/admin/integrations`.

## Обновление

```bash
git pull
docker compose -f docker-compose.prod.yml --env-file .env.production build
./scripts/backup.sh prod                                    # перед миграциями — всегда
docker compose -f docker-compose.prod.yml --env-file .env.production up -d    # migrate выполнится перед api
```

Миграции применяются сервисом `migrate` до старта API. Откат кода с откатом схемы:
`docker compose … run --rm migrate alembic downgrade <ревизия>` — только после проверки на копии БД.

## Резервное копирование

**База данных** — `scripts/backup.sh prod` (pg_dump custom format, проверка архива `pg_restore --list`,
ротация `KEEP_DAYS=14`):

```bash
# crontab -e на сервере
0 3 * * *  cd /opt/skos/backend && ./scripts/backup.sh prod >> /var/log/skos-backup.log 2>&1
```

Бэкапы содержат персональные данные: копируйте их **в другое хранилище в РФ**, в зашифрованном виде
(например, `rclone` с crypt-remote в отдельный бакет) и с ограниченным доступом. Сроки хранения бэкапов должны
соответствовать политике обработки ПДн: обезличенные/удалённые данные исчезают из бэкапов по мере ротации.

**Восстановление** — `scripts/restore.sh backups/skos-<дата>.dump prod` (останавливает api/worker, восстанавливает
в одной транзакции, запускает migrate). Регулярно проверяйте восстановление на отдельной БД:

```bash
docker compose exec -T postgres createdb -U skos skos_restore_check
docker compose exec -T postgres pg_restore -U skos -d skos_restore_check --no-owner < backups/skos-….dump
```

**Медиа** — включите версионирование бакета у S3-провайдера или синхронизируйте в резервный бакет:
`rclone sync s3:skos-media backup-s3:skos-media-backup`.

**Redis** не требует бэкапа: в нём только счётчики rate limit и очередь задач (письма лежат в PostgreSQL outbox).

## Масштабирование (когда понадобится)

* `WEB_CONCURRENCY` — число процессов uvicorn; `--concurrency` worker-а.
* `api` и `worker` — без состояния, можно запускать несколько экземпляров. `scheduler` (Celery beat) — **строго
  один**.
* PostgreSQL — управляемый сервис провайдера с автоматическими бэкапами и PITR — предпочтительнее, чем
  контейнер, когда появится бюджет; тогда уберите сервис `postgres` и задайте `DATABASE_URL`.
* Статику изображений отдавайте через CDN поверх бакета (`MEDIA_PUBLIC_BASE_URL`).

## Переменные окружения

Полный список с пояснениями — `.env.production.example` (production) и `.env.example` (разработка);
значения по умолчанию — `app/core/config.py`. Секреты — только в `.env.production` на сервере (или в секретах
CI/CD), никогда в git.
