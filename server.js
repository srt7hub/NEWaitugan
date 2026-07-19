import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import 'dotenv/config';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const PORT = process.env.PORT || 8080;

// Плейсхолдеры из .env.example считаем «не заданными» — иначе на свежем сервере
// сервер попытался бы слать в Telegram фейковым токеном, а посетитель увидел бы
// «Заявка отправлена». Тихая потеря заявок опаснее честной ошибки.
const isReal = (v) => typeof v === 'string' && v.length > 0 &&
  !v.startsWith('123456789:AA') && !v.startsWith('[') && v !== '-1001234567890';

const TELEGRAM_BOT_TOKEN = isReal(process.env.TELEGRAM_BOT_TOKEN) ? process.env.TELEGRAM_BOT_TOKEN : '';
const TELEGRAM_CHAT_ID = isReal(process.env.TELEGRAM_CHAT_ID) ? process.env.TELEGRAM_CHAT_ID : '';

if (!TELEGRAM_BOT_TOKEN || !TELEGRAM_CHAT_ID) {
  console.error('[!] TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID не заданы (или это плейсхолдеры).');
  console.error('    Впишите реальные значения в .env и перезапустите: pm2 restart glavpopricepam');
}

const app = express();
app.set('trust proxy', 1); // за nginx: req.ip должен быть реальным, иначе rate-limit бесполезен
app.use(express.json({ limit: '10kb' }));

/* Примитивный лимит: не больше 5 заявок с одного IP за 10 минут.
   Держим в памяти — для лендинга этого достаточно, внешний стор не нужен. */
const WINDOW_MS = 10 * 60 * 1000;
const MAX_PER_WINDOW = 5;
const hits = new Map();

/* Проверка и списание разведены намеренно: если списывать на входе, то опечатка
   в телефоне тратит попытку, и человек, дважды ошибившись, упирается в лимит.
   Поэтому квоту расходуют только заявки, реально ушедшие в Telegram. */
function isRateLimited(ip) {
  const now = Date.now();
  const fresh = (hits.get(ip) || []).filter(t => now - t < WINDOW_MS);
  hits.set(ip, fresh);
  return fresh.length >= MAX_PER_WINDOW;
}

function recordHit(ip) {
  const now = Date.now();
  const fresh = (hits.get(ip) || []).filter(t => now - t < WINDOW_MS);
  fresh.push(now);
  hits.set(ip, fresh);
}

// Чтобы Map не росла бесконечно
setInterval(() => {
  const now = Date.now();
  for (const [ip, times] of hits) {
    const fresh = times.filter(t => now - t < WINDOW_MS);
    if (fresh.length) hits.set(ip, fresh);
    else hits.delete(ip);
  }
}, WINDOW_MS).unref();

const esc = (s) => String(s).replace(/[<>&]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c]));
const clean = (v, max) => String(v ?? '').trim().slice(0, max);

app.post('/api/lead', async (req, res) => {
  if (isRateLimited(req.ip)) {
    return res.status(429).json({ error: 'Слишком много заявок. Попробуйте позже или позвоните нам.' });
  }

  const { name, phone, message, company, agreed } = req.body ?? {};

  // honeypot: настоящий человек это поле не видит и не заполняет
  if (clean(company, 100)) return res.json({ ok: true });

  // согласие на обработку ПДн (152-ФЗ) — обязательно, проверяем и на сервере
  if (agreed !== true) return res.status(400).json({ error: 'Требуется согласие на обработку персональных данных.' });

  const n = clean(name, 100);
  const p = clean(phone, 30);
  const m = clean(message, 2000);

  if (n.length < 2) return res.status(400).json({ error: 'Укажите имя.' });
  if ((p.match(/\d/g) || []).length < 10) return res.status(400).json({ error: 'Укажите корректный телефон.' });

  if (!TELEGRAM_BOT_TOKEN || !TELEGRAM_CHAT_ID) {
    return res.status(503).json({ error: 'Приём заявок временно не настроен. Позвоните нам, пожалуйста.' });
  }

  const text = [
    '🚚 <b>Новая заявка с сайта</b>',
    '',
    `<b>Имя:</b> ${esc(n)}`,
    `<b>Телефон:</b> ${esc(p)}`,
    m ? `<b>Задача:</b> ${esc(m)}` : '<b>Задача:</b> —',
    '',
    `<i>${new Date().toLocaleString('ru-RU', { timeZone: 'Europe/Moscow' })} МСК</i>`,
  ].join('\n');

  try {
    const tg = await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: TELEGRAM_CHAT_ID,
        text,
        parse_mode: 'HTML',
        disable_web_page_preview: true,
      }),
      signal: AbortSignal.timeout(10000),
    });

    const data = await tg.json().catch(() => ({}));
    if (!tg.ok || !data.ok) {
      // Ответ Telegram пишем в лог, но НЕ отдаём наружу — там бывает эхо токена/чата
      console.error('[telegram] отказ:', tg.status, data);
      return res.status(502).json({ error: 'Не удалось отправить заявку. Позвоните нам, пожалуйста.' });
    }

    recordHit(req.ip);
    console.log(`[lead] ${n} / ${p}`);
    return res.json({ ok: true });
  } catch (err) {
    console.error('[telegram] ошибка сети:', err?.message || err);
    return res.status(502).json({ error: 'Не удалось отправить заявку. Позвоните нам, пожалуйста.' });
  }
});

// Раздаём собранный фронтенд
const dist = path.join(__dirname, 'dist');
app.use(express.static(dist));
app.get('*', (_req, res) => res.sendFile(path.join(dist, 'index.html')));

app.listen(PORT, () => {
  console.log(`Сервер слушает http://localhost:${PORT}`);
});
