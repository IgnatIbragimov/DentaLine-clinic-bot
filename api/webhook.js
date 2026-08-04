// api/webhook.js
// ЕДИНСТВЕННАЯ точка входа для Telegram.
// Vercel превращает этот файл в функцию по адресу
//   https://<ваш-проект>.vercel.app/api/webhook
// Telegram шлёт сюда POST на каждое сообщение и нажатие кнопки.

import { handleUpdate } from '../lib/router.js';
import { config } from '../lib/config.js';

export default async function handler(req, res) {
  // GET (например, открыли адрес в браузере) — проверка «бот жив».
  if (req.method !== 'POST') {
    return res.status(200).send(`${config.clinicName} bot is running`);
  }

  // Telegram присылает секрет в заголовке, если он был указан в setWebhook.
  const secret = req.headers['x-telegram-bot-api-secret-token'];
  if (process.env.WEBHOOK_SECRET && secret !== process.env.WEBHOOK_SECRET) {
    return res.status(401).send('Unauthorized');
  }

  try {
    const update = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
    await handleUpdate(update);
  } catch (e) {
    // Логируем, но НЕ отдаём ошибку Telegram — иначе он будет слать
    // этот же апдейт снова и снова.
    console.error('[webhook]', e);
  }

  return res.status(200).send('OK');
}
