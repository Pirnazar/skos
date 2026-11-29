# SKOS на сервере yatlama.com → https://skos.store

Сервер `144.31.63.249` (Ubuntu 24.04, 1 vCPU / 2 ГБ RAM) общий с yatlama.com и cargo.yyldyrymcargo.com.
SSH: `ssh -i ~/.ssh/yyldyrym_allinone root@144.31.63.249`.

```
Интернет ─443─▶ nginx (хостовый, certbot) ─┬─ /            ▶ 127.0.0.1:3200  web    (Next.js: витрина + /admin)
                                           ├─ /skos-media/ ▶ 127.0.0.1:9200  minio  (только GET объектов)
                                           ├─ /api/v1/webhooks/, /health/live ▶ 127.0.0.1:8200 api
                                           └─ /api/v1/*    ▶ 404 (браузер ходит в API только через Next.js)
web ─▶ api (FastAPI) ─▶ postgres, redis, minio;  worker (Celery + beat, один экземпляр)
```

| На сервере | Что |
|---|---|
| `/opt/skos/docker-compose.yml` | копия `docker-compose.yml` отсюда |
| `/opt/skos/.env` | секреты (chmod 600, только на сервере) |
| `/opt/skos/backup.sh`, `backups/` | pg_dump, systemd-таймер `skos-backup.timer` в 03:30, хранение 14 дней |
| `/etc/nginx/sites-available/skos.store` | копия `nginx-skos.store.conf` |
| `/etc/letsencrypt/live/skos.store` | сертификат, автопродление certbot.timer (хук перезагружает nginx) |

## Автоматическое обновление

GitHub Actions проверяет frontend и backend на каждом pull request в `main`. После слияния
проверки повторяются на `main`, затем GitHub собирает два Docker-образа. На сервер передаются
готовые образы с тегом `git-<commit SHA>`. Скрипт на сервере сохраняет резервную копию PostgreSQL,
применяет миграции и проверяет API и каталог. Тот же процесс можно запустить вручную из
**Actions → SKOS CI/CD → Run workflow**, выбрав `main`.

Доступ к деплою использует окружение GitHub `production` с разрешённой веткой `main`.
В окружении хранятся `SKOS_DEPLOY_SSH_KEY` (отдельный ключ) и `SKOS_DEPLOY_KNOWN_HOSTS` (публичный
ключ хоста). Администратор сервера устанавливает `deploy-from-github.sh` в `/opt/skos/`
и привязывает SSH-ключ через `restrict,command="/opt/skos/deploy-from-github.sh"` в `authorized_keys`.
Команда `probe` показывает запущенные версии, команда `deploy <commit SHA>` принимает образы через stdin.

Деплой обновляет приложения и миграции. Изменения Nginx, инфраструктуры в Compose и настроек
сервера администратор применяет на VPS. После успешного деплоя теги приложений записываются
в `/opt/skos/docker-compose.override.yml`. Обычный `docker compose --env-file .env` загружает
этот файл автоматически.

При ошибке после запуска контейнеров скрипт возвращает предыдущие образы. Миграции должны быть
совместимы с предыдущей версией приложения для такого отката. Резервная копия остаётся в
`/opt/skos/backups/`, журнал последней попытки доступен администратору в `/opt/skos/.deploy.log`.

## Ручное обновление до перехода на GitHub Actions

Если уже есть `docker-compose.override.yml`, активные теги приложений берутся из него.

Образы собираются на рабочей машине (сервер слишком слабый для сборки Next.js). Поднимите `SKOS_VERSION`.

```bash
V=1.0.2
docker build --target prod -t skos-backend:$V backend
docker build -t skos-web:$V --build-arg NEXT_PUBLIC_SITE_URL=https://skos.store --build-arg NEXT_PUBLIC_IMAGE_HOSTS=skos.store frontend
docker save skos-backend:$V skos-web:$V | gzip -1 | ssh -i ~/.ssh/yyldyrym_allinone root@144.31.63.249 'gunzip | docker load'
ssh -i ~/.ssh/yyldyrym_allinone root@144.31.63.249 "cd /opt/skos && ./backup.sh && sed -i 's/^SKOS_VERSION=.*/SKOS_VERSION=$V/' .env && docker compose --env-file .env up -d && docker image prune -f"
```

Миграции (`migrate`) выполняются автоматически перед стартом `api`.

Версия **1.0.2**: только рынок RU и цены RUB в витрине/админке. В `releases/1.0.2/`
на сервере сохранены конфигурация до обновления, снимок наличия Wildberries и
отчёт импорта. Скрипт `update-1.0.2.sh` проверяет снимок на базе сервера, запускает
новые образы и переносит остатки по размерам. Данные yatlama.com не меняются.

Для этого обновления зависимости не менялись: проверены одинаковые исходные
образы 1.0.1 на рабочей машине и сервере. Вместо передачи полных образов файлы
`/app/.next`, `public`, `server.js`, `package.json` и backend `app/`, `scripts/`
из проверенных образов 1.0.2 упакованы в архив 4,5 МБ. На сервере образы собраны
через `Dockerfile.web-update` и `Dockerfile.backend-update` поверх 1.0.1,
без повторной сборки Next.js или установки зависимостей. Архив и Dockerfile
сохранены в `releases/1.0.2/`; локальный `release-cache/` исключён из Git.

Версия **1.0.3** (8.11.2026): виртуальная примерочная (`/ru/virtual-wardrobe`), вход и регистрация
покупателей, раздел «Примерочная» в админке; миграция `0003_virtual_wardrobe` (только новые таблицы).
Выпущена так же, как 1.0.2, — архивом кода поверх образов 1.0.2 (`Dockerfile.*-update` с
`--build-arg BASE_VERSION=1.0.2`; backend-патч теперь включает `alembic/`). Новые настройки compose:
`S3_PRIVATE_BUCKET=skos-private` и второй бакет MinIO без анонимного доступа. AI-примерка выключена
(`enabled=false`, ключа FASHN нет) — включается в админке после `FASHN_API_KEY` в `.env` и юридической проверки
(см. `docs/virtual-wardrobe.md`). Откат: `cp releases/1.0.3/compose-before.yml docker-compose.yml`,
`SKOS_VERSION=1.0.2` в `.env`, `docker compose --env-file .env up -d` (новые таблицы старой версии не мешают);
бэкап до обновления — `backups/skos-20261107T164950Z.dump`.

Версия **1.0.4** (8.11.2026): пункт меню «AI Гардероб» с выделением, исправлено переполнение шапки на
1280–1440 px. Только витрина: `skos-web:1.0.4` собран через `Dockerfile.web-update` с `BASE_VERSION=1.0.3`,
`skos-backend:1.0.4` — тег того же образа 1.0.3. `FASHN_API_KEY` задан в `.env` и проверен (FASHN принимает
ключ). Тогда же AI-примерка включена с малыми лимитами: FASHN tryon-v1.6, 3 в сутки на покупателя, 6 на IP,
30 на магазин, 1 одновременная задача (изменение записано в журнал аудита как `deploy@claude-code`).

Версия **1.0.6** (28.11.2026): у администраторов убрана двухфакторная аутентификация — вход только по email и
паролю, эндпоинты `/admin/auth/mfa/*` удалены, `ADMIN_MFA_REQUIRED` убран из `.env`. Выпущена патчем кода поверх
образов 1.0.5 (`Dockerfile.*-update` с `BASE_VERSION=1.0.5`; `node_modules` 1.0.5 и 1.0.6 сверены и совпадают),
миграций нет. Колонки `mfa_*` в таблице пользователей остались, но не используются. Откат:
`cp releases/1.0.6/env-before .env` (вернёт `SKOS_VERSION=1.0.5` и `ADMIN_MFA_REQUIRED=true`),
`docker compose --env-file .env up -d`; бэкап до обновления — `backups/skos-20261127T170705Z.dump`.

## Что ещё не настроено

* **E-mail** — `EMAIL_BACKEND=disabled`. Заполните `SMTP_*` в `/opt/skos/.env`, поставьте `EMAIL_BACKEND=smtp`, `docker compose --env-file .env up -d`.
* **Оплата** — ключи ЮKassa / T-Bank пустые.
* **AI-примерка** — включена с малыми лимитами; юридическая проверка (152-ФЗ, трансграничная передача) не сделана; воркер работает с `--concurrency=1`, поэтому при включении примерки
  длинные задачи (до 3 минут) будут занимать очередь уведомлений — держите `maxConcurrentJobs=1` или добавьте воркер.
* **www.skos.store** — нет DNS-записи; после добавления A-записи на 144.31.63.249:
  `certbot certonly --webroot -w /var/www/letsencrypt -d skos.store -d www.skos.store --expand` и редирект в nginx.
* **Вход в админку** — по email и паролю, без двухфакторной аутентификации.
