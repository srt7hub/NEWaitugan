# Развёртывание на сервере (Ubuntu 24.04)

Пошаговая инструкция, как запустить сайт на VPS и открыть его по
`https://glavpopricepam.ru`. Все команды выполняются на сервере под `root`.

Предполагается, что DNS уже настроен (A-записи `@` и `www` → IP сервера) —
это уже сделано.

---

## Шаг 0. Подключиться к серверу

На своём компьютере (Windows — PowerShell, Mac/Linux — Terminal):

```bash
ssh root@199.189.254.104
```

Приглашение станет вида `root@...:~#` — вы на сервере.

> Если ещё не сменили пароль root (его отправляли в переписку — он больше не
> секрет), сделайте это сразу: команда `passwd`.

---

## Шаг 1. Скачать проект и запустить установку

```bash
apt-get update && apt-get install -y git
git clone https://github.com/srt7hub/NEWaitugan.git /var/www/glavpopricepam
cd /var/www/glavpopricepam
bash deploy/setup.sh
```

Скрипт сам поставит Node.js, nginx, PM2, соберёт сайт и запустит его.
Занимает несколько минут. В конце он напишет, что сайт работает по `http://…`.

> **Если сборка (`npm run build`) падает с ошибкой памяти** (на VPS с 1 ГБ RAM),
> добавьте файл подкачки и запустите скрипт снова:
> ```bash
> fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
> echo '/swapfile none swap sw 0 0' >> /etc/fstab
> ```

---

## Шаг 2. Вписать токен Telegram-бота

Пока токен не вписан, форма честно отвечает «Приём заявок временно не настроен»
(а не делает вид, что заявка ушла). Откройте `.env`:

```bash
nano /var/www/glavpopricepam/.env
```

Впишите **новый** токен (после перевыпуска у @BotFather) и chat_id:

```
TELEGRAM_BOT_TOKEN="ваш_новый_токен"
TELEGRAM_CHAT_ID="-5431695663"
PORT="8080"
```

Сохранить в nano: `Ctrl+O`, `Enter`, затем `Ctrl+X`. Перезапустить сайт:

```bash
pm2 restart glavpopricepam
```

---

## Шаг 3. Проверить, что сайт открывается по HTTP

В браузере: `http://glavpopricepam.ru` — должен открыться сайт.
Если открылся — переходим к HTTPS.

---

## Шаг 4. Открыть порты (если включён файрвол)

```bash
ufw allow 'Nginx Full' 2>/dev/null || true
ufw allow OpenSSH 2>/dev/null || true
```

---

## Шаг 5. Выпустить бесплатный HTTPS-сертификат

```bash
apt-get install -y certbot python3-certbot-nginx
certbot --nginx -d glavpopricepam.ru -d www.glavpopricepam.ru
```

Certbot спросит e-mail (для уведомлений об истечении) и согласие с условиями.
На вопрос про редирект HTTP→HTTPS выберите **2 (Redirect)** — чтобы сайт всегда
открывался по https.

Сертификат продлевается автоматически. Проверить: `certbot renew --dry-run`.

Готово — сайт работает по `https://glavpopricepam.ru`.

---

## Обновление сайта в будущем

Когда в коде что-то поменялось и запушено в GitHub:

```bash
cd /var/www/glavpopricepam
bash deploy/setup.sh
```

Скрипт подтянет свежий код, пересоберёт и перезапустит сайт. `.env` не трогается.

---

## Полезные команды

| Команда | Что делает |
|---|---|
| `pm2 status` | состояние сайта (online / stopped) |
| `pm2 logs glavpopricepam` | логи сайта, в т.ч. приходящие заявки |
| `pm2 restart glavpopricepam` | перезапустить сайт |
| `systemctl reload nginx` | перечитать конфиг nginx |
| `nginx -t` | проверить конфиг nginx на ошибки |

---

## Если что-то не так

- **Сайт не открывается по http** — проверьте `pm2 status` (должно быть `online`)
  и `nginx -t`. Логи: `pm2 logs glavpopricepam`.
- **Форма пишет «Не удалось отправить»** — проверьте токен/chat_id в `.env`
  и `pm2 logs` (ответ Telegram пишется туда). Curl-проверка:
  ```bash
  curl -X POST localhost:8080/api/lead -H 'Content-Type: application/json' \
    -d '{"name":"Тест","phone":"+79174770317","agreed":true}'
  ```
  Ждём `{"ok":true}` и сообщение в группе.
- **certbot не выпускает сертификат** — убедитесь, что домен уже указывает на
  сервер (`ping glavpopricepam.ru` покажет IP) и порт 80 открыт.
