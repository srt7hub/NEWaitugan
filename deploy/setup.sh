#!/usr/bin/env bash
# Развёртывание сайта «Главный по прицепам» на Ubuntu 24.04.
# Ставит Node.js, nginx, PM2, собирает сайт и запускает его.
# HTTPS выпускается отдельно (см. DEPLOY.md, шаг 5) — после того как убедимся,
# что по http сайт открывается.
#
# Запуск (от root):  bash deploy/setup.sh
# Повторный запуск безопасен — обновляет уже развёрнутый сайт.

set -euo pipefail

DOMAIN="glavpopricepam.ru"
APP_DIR="/var/www/glavpopricepam"
REPO="https://github.com/srt7hub/NEWaitugan.git"
NODE_MAJOR="22"

say() { echo -e "\n\033[1;35m==>\033[0m \033[1m$*\033[0m"; }

[ "$(id -u)" -eq 0 ] || { echo "Запустите от root: sudo bash deploy/setup.sh"; exit 1; }

say "1/7 Обновление списка пакетов и базовые утилиты"
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq git curl ca-certificates >/dev/null

say "2/7 Node.js ${NODE_MAJOR}.x"
if ! command -v node >/dev/null || [ "$(node -v | grep -oE '[0-9]+' | head -1)" -lt "$NODE_MAJOR" ]; then
  curl -fsSL "https://deb.nodesource.com/setup_${NODE_MAJOR}.x" | bash - >/dev/null
  apt-get install -y -qq nodejs >/dev/null
fi
echo "   node $(node -v), npm $(npm -v)"

say "3/7 nginx и PM2"
apt-get install -y -qq nginx >/dev/null
command -v pm2 >/dev/null || npm install -g pm2 >/dev/null

say "4/7 Код проекта в ${APP_DIR}"
if [ -d "$APP_DIR/.git" ]; then
  git -C "$APP_DIR" fetch --quiet origin
  git -C "$APP_DIR" reset --hard --quiet origin/main
else
  mkdir -p "$(dirname "$APP_DIR")"
  git clone --quiet "$REPO" "$APP_DIR"
fi

say "5/7 Установка зависимостей и сборка"
cd "$APP_DIR"
npm ci --no-audit --no-fund
npm run build

# .env: если ещё нет — создаём из примера и предупреждаем
if [ ! -f "$APP_DIR/.env" ]; then
  cp "$APP_DIR/.env.example" "$APP_DIR/.env"
  ENV_MISSING=1
fi

say "6/7 Запуск сайта через PM2"
# Порт берётся из .env (server.js грузит dotenv) — не полагаемся на проброс через PM2
pm2 delete glavpopricepam >/dev/null 2>&1 || true
pm2 start server.js --name glavpopricepam
pm2 save >/dev/null
# автозапуск PM2 после перезагрузки сервера
pm2 startup systemd -u root --hp /root >/dev/null 2>&1 || true

say "7/7 Настройка nginx"
cp "$APP_DIR/deploy/nginx.conf" /etc/nginx/sites-available/glavpopricepam
ln -sf /etc/nginx/sites-available/glavpopricepam /etc/nginx/sites-enabled/glavpopricepam
rm -f /etc/nginx/sites-enabled/default
nginx -t
systemctl reload nginx

echo -e "\n\033[1;32m════════════════════════════════════════════\033[0m"
echo -e "\033[1;32m  Готово. Сайт запущен по http://${DOMAIN}\033[0m"
echo -e "\033[1;32m════════════════════════════════════════════\033[0m"

if [ "${ENV_MISSING:-0}" = "1" ]; then
  echo -e "\n\033[1;33m⚠  ВАЖНО: форма заявок пока не работает.\033[0m"
  echo "   Впишите токен бота и chat_id в ${APP_DIR}/.env:"
  echo "       nano ${APP_DIR}/.env"
  echo "   затем перезапустите:"
  echo "       pm2 restart glavpopricepam"
fi

echo -e "\n\033[1mДалее — HTTPS (см. DEPLOY.md, шаг 5):\033[0m"
echo "   apt-get install -y certbot python3-certbot-nginx"
echo "   certbot --nginx -d ${DOMAIN} -d www.${DOMAIN}"
