# FoodiePet — отдельный деплой Telegram Mini App

Один сервис (Fastify) раздаёт и фронтенд, и API. Нужен **HTTPS** — Telegram требует его для Mini App.

## Переменные окружения
См. `miniapp/server/.env.example`. Кратко:
| Переменная | Зачем | В проде |
|---|---|---|
| `BOT_TOKEN` | Проверка подписи initData (авторизация игроков) | обязателен |
| `DATABASE_URL` | PostgreSQL; без него — MemoryDb (данные теряются) | настоятельно рекомендован |
| `PORT` | Порт HTTP (хостинг задаёт сам) | авто |
| `DEV_MODE=1` | Отключает проверку initData | **никогда** |

## Вариант A — Docker (VPS / Fly.io / Render / Railway / любой docker-хост)
```bash
docker build -t astraapp .
docker run -d --name astraapp -p 8787:8787 \
  -e BOT_TOKEN=... -e DATABASE_URL=postgres://... \
  --restart unless-stopped astraapp
```
На Fly.io: `fly launch` (подхватит Dockerfile) → `fly secrets set BOT_TOKEN=... DATABASE_URL=...` → `fly deploy`. HTTPS из коробки.

## Вариант B — Render.com (бесплатный старт)
1. New → Web Service → подключи репозиторий.
2. Environment: **Docker**.
3. Add Environment Variables: `BOT_TOKEN`, `DATABASE_URL` (создай отдельную базу PostgreSQL).
4. Deploy → получишь `https://<имя-сервиса>.onrender.com`.

## Вариант C — без Docker (Node 22 на VPS + nginx)
```bash
cd miniapp && npm ci
cd server && npm ci && npm run build   # соберёт сервер и скопирует фронт в dist/client-dist
node dist/index.js                      # проверь, что в логе: [static] раздаём фронтенд из .../client-dist
```
Дальше systemd-unit + nginx с Let's Encrypt (`certbot --nginx`).

## Подключение к Telegram (@BotFather)
1. Создай отдельного бота для тестовой версии FoodiePet через `/newbot` и сохрани токен в `BOT_TOKEN`.
2. Bot Settings → **Mini App** → Configure Mini App → укажи HTTPS-URL из деплоя (например `https://<имя-сервиса>.onrender.com/`).
3. Optionally: `/setuserpic`, описание, `Menu Button` → откроет апп одной кнопкой.
4. Открой бота в Telegram → мини-апп должен запуститься; авторизация пройдёт автоматически через initData.

## Быстрая проверка прода
```bash
curl https://your-domain/api/health          # {"ok":true,"storage":"postgres"}
curl "https://your-domain/api/foods/search?q=кур"
```
Если `storage:"memory"` после рестарта — не задан `DATABASE_URL`.

## Локальный прогон «как в проде»
```bash
cd miniapp/server
npm run build            # tsc + сборка фронта + копирование в dist/client-dist
DEV_MODE=1 DATABASE_URL='' node dist/index.js   # затем открыть http://127.0.0.1:8787
```

## Проверка готового образа до публикации

Из корня проекта выполните обе команды. Проверка запускает приложение внутри изолированного контейнера и запрашивает состояние API, JavaScript главной страницы и гречневую кашу из каталога.

```sh
docker build -t astraapp:ci .
docker run --rm -i --network none astraapp:ci sh -s < scripts/check-container.sh
```

Если облачный прокси требует собственный корневой сертификат, передайте его только в фазу установки зависимостей через BuildKit.

```sh
docker build --secret id=proxy_ca,src="$CODEX_PROXY_CERT" -t astraapp:ci .
```
