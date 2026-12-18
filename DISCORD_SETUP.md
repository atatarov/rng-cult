# RNG Cult v0.4 — тестовый запуск внутри Discord

## 1. Создать Discord Application

1. Открой https://discord.com/developers/applications и нажми New Application.
2. General Information → Application ID.
3. OAuth2 → Client Secret.
4. Bot → Token (для нового приложения при необходимости Reset Token). Используй токен **того же приложения**, не токен личного аккаунта. Добавлять бота в голосовой канал не нужно.
5. Если доступна настройка Installation → User Install, включи её с областью applications.commands.
6. Activities → Settings → Enable Activities. В Supported Platforms включи Desktop и Web; не включай URL Override. В интерфейсе портала названия могут немного отличаться.

Секреты не отправляй в чат, не коммить в Git, не добавляй в VITE_* переменные. Они нужны только на сервере.

## 2. Запустить сервер

Из корня проекта (Node.js 22 LTS или новее):

```bash
cp -n .env.example .env
```

Открой .env в редакторе и впиши значения:

```dotenv
DISCORD_CLIENT_ID=твой_application_id
DISCORD_CLIENT_SECRET=твой_client_secret
DISCORD_BOT_TOKEN=твой_bot_token
PORT=3001
```

```bash
npm ci
npm run build
npm start
```

На http://localhost:3001/health ожидается {"ok":true,"discord":true} (это проверка наличия конфигурации, не правильности секретов). Не закрывай терминал. В режиме обычного браузера вход по имени работает и без Discord.

## 3. Открыть локальный сервер по HTTPS

Во втором терминале, если cloudflared ещё не установлен (macOS с Homebrew):

```bash
brew install cloudflared
cloudflared tunnel --url http://localhost:3001
```

Скопируй выданный HTTPS-адрес вида https://example.trycloudflare.com. Это временный туннель к твоему компьютеру, не постоянный хостинг. Если выбран другой PORT, замени 3001 на него.

В Discord Developer Portal → Activities → URL Mappings:
- Prefix: /
- Target: example.trycloudflare.com (без https://, без конечного слеша)

Сохрани. Все запросы (HTML, JS, /api и Socket.IO WebSocket) будут идти через один origin, дополнительных маппингов не требуется.

## 4. Первый запуск

- Discord → User Settings → Advanced → Developer Mode.
- Войди в голосовой канал своего небольшого тестового сервера.
- Открой Activities / Activity Shelf. Выбери RNG Cult среди приложений для разработки.
- Подтверди разрешения, если Discord их запросит.
- Пригласи друга в то же Activity через кнопку приглашения или через интерфейс Discord. Для непубличного приложения может требоваться добавить друга в App Testers в портале и дождаться принятия приглашения. Ограничения на непроверенные Activities определяет Discord.
- Проверь, что у вас общий список каналов, видны оба участника, а действия и результаты синхронны.

При новом запуске туннеля адрес может смениться — исправь URL Mapping. После теста останови туннель и удали временный mapping. Для постоянного использования потребуется стабильный HTTPS-хостинг Node.js с WebSocket и соблюдение требований Discord к публикации Activities.

## Что уже реализовано

- Discord Embedded App SDK: authorize, authenticate, openInviteDialog.
- Серверный OAuth2 code exchange, проверка профиля Discord, серверная сессия.
- Проверка членства пользователя в конкретной Activity через Discord API, отдельная комната на instanceId; гость без авторизации не может войти по коду.
- При повторном входе тем же аккаунтом игрок восстанавливается в существующей комнате. Статистика отдельно по Discord ID в localStorage текущего клиента.
- Веб-режим сохранён. База данных не нужна для теста; комнаты и сессии существуют в памяти одного процесса.

## Если что-то пошло не так

- В игре написано, что Discord не настроен: проверь .env, перезапусти npm start.
- Discord отклонил код: проверь, что Application ID и Client Secret принадлежат одному приложению.
- Discord не подтвердил участие: проверь Bot Token, действительно ли игра открыта в Activity, включено ли приложение.
- Не грузится Activity: проверь туннель, корневой URL Mapping и платформу.
- Не находится непубличная игра: проверь Developer Mode, App Testers и ограничения Discord.
- При отключении или перезапуске сервера может потребоваться заново открыть Activity.

## Документация Discord

- https://docs.discord.com/developers/activities/building-an-activity
- https://docs.discord.com/developers/activities/development-guides/local-development
- https://docs.discord.com/developers/resources/application#get-application-activity-instance
