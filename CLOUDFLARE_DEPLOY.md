# RNG Cult v0.5 — бесплатный Cloudflare Deployment

> Для версии v1.0 сначала следуйте инструкции [RELEASE_V1.md](RELEASE_V1.md) по обязательной настройке D1.

На Workers Free используются статические файлы React и один SQLite-backed Durable Object для синхронизации лобби (нативные WebSockets, hibernation, alarms). Это не Pages и не Containers. Платный план не требуется; бесплатные суточные квоты ограничены. При их исчерпании сервис может возвращать ошибки, а не автоматически масштабироваться. В этой версии также установлен лимит 20 комнат, 30 игроков в комнате, 120 одновременных соединений для одного хаба.

## 1. Обновить репозиторий

Требуется Node.js 22.19+ (или актуальная LTS). Проверь node -v.

Останови локальный npm start, скачай архив и распакуй из корня проекта.

```bash
unzip -o ~/Downloads/rng-cult-v0.5.zip
npm ci
npm test
npm run build:cloud
```

В Git не отправлять .env, .dev.vars, node_modules, dist, .wrangler. Все секреты остаются локально или в Cloudflare runtime secrets. Проверь:

```bash
git check-ignore .env
git status
```

Если Git уже настроен:
```bash
git add .
git status
git commit -m "v0.5 Cloudflare Workers and legal pages"
git push
```

Если репозитория ещё нет, создай пустой приватный GitHub-репозиторий rng-cult (можно сделать публичным позже) и установи remote.

```bash
git init
git add .
git status
git commit -m "RNG Cult v0.5"
git branch -M main
git remote add origin https://github.com/YOUR_USERNAME/rng-cult.git
git push -u origin main
```

Не используй этот второй блок, если remote уже настроен. Если секреты когда-либо попали в git, удали их из истории и замени в Discord Developer Portal.

## 2. Первый деплой

Вариант А — из терминала (самый простой):

```bash
npx wrangler login
npm run deploy
```

Выбери свой Cloudflare аккаунт на бесплатном Workers Free. Wrangler создаёт Worker rng-cult и SQLite Durable Object согласно wrangler.jsonc. Если предложено подключить платный план, не подтверждай: проверь настройки Free. Адрес вида https://rng-cult.<твой-поддомен>.workers.dev появится в результате deploy.

Затем добавь три секретных значения, используя интерактивные команды (значения брать из своего .env):

```bash
npx wrangler secret put DISCORD_CLIENT_ID
npx wrangler secret put DISCORD_CLIENT_SECRET
npx wrangler secret put DISCORD_BOT_TOKEN
```

Каждая команда запросит значение. Не копируй значения в shell history, публичные репозитории и переписку.

Вариант Б — подключить GitHub сразу в Cloudflare dashboard:
Workers & Pages → Create → Import a repository/Connect GitHub → rng-cult.
Выбери Worker (не Pages), имя rng-cult, production branch main, root проекта,
Build command: npm run build:cloud
Deploy command: npx wrangler deploy
После deploy в Worker → Settings → Variables and Secrets добавь те же три runtime secrets, не build variables.

Для автоматических обновлений после варианта А подключи репозиторий к существующему Worker в Settings → Build, используя эти же команды.

## 3. Проверка

Открой фактический адрес Worker в браузере:
- /health — ожидается {"ok":true,"discord":true,"transport":"websocket"}
- / — обычный веб-режим
- /privacy — Privacy Policy, русский + английский
- /terms — Terms of Service, русский + английский

В документах указан контакт alexrock_777@mail.ru. Это стартовые документы, а не юридическая экспертиза: проверь данные оператора, фактическое хранение и порядок обработки запросов. По обращениям игроков нужно реально предоставлять доступ, исправление и удаление данных. Для теста: кнопка сброса личной статистики удаляет текущий профиль с устройства, пустые игровые комнаты автоматически удаляются по таймеру. Не включай Discoverability, пока полноценный порядок обработки запросов и правовые требования не проверены.

## 4. Discord Developer Portal

General Information:
- Terms of Service URL: https://<фактический-worker>/terms
- Privacy Policy URL: https://<фактический-worker>/privacy

Activities → URL Mappings:
- Prefix: /
- Target: <фактический-worker>.workers.dev (без https://)

Удали временный mapping на trycloudflare.com. Перезапусти Activity и проверь двух пользователей. Проверка приложения Discord — отдельный этап, ссылки сами по себе не гарантируют одобрение и доступ на больших серверах.

## 5. Локальный запуск

Обычная версия:
```bash
npm run build
npm start
```
Для Cloudflare runtime:
```bash
npm run build:cloud
npm run cloud:dev
```
Для Discord OAuth в локальном wrangler используй файл .dev.vars с теми же тремя значениями, не коммить его. Для cloud build нужен wrangler dev, не npm start.

Документация:
- https://developers.cloudflare.com/durable-objects/platform/pricing/
- https://developers.cloudflare.com/durable-objects/best-practices/websockets/
- https://developers.cloudflare.com/workers/ci-cd/builds/configuration/
