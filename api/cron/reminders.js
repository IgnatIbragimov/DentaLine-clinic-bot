// api/cron/reminders.js
// Напоминания пациентам за день до приёма.
//
// Как это устроено в serverless (постоянного процесса нет):
//   • в vercel.json задан cron "0 9 * * *" — Vercel сам вызывает этот адрес
//     раз в сутки в 09:00 UTC;
//   • функция берёт все активные записи на ЗАВТРА и рассылает напоминания.
//
// Защита: Vercel добавляет заголовок Authorization: Bearer <CRON_SECRET>,
// если переменная CRON_SECRET задана. Проверяем, чтобы эндпоинт нельзя
// было дёрнуть со стороны.

import { supabase } from '../../lib/supabase.js';
import { sendMessage } from '../../lib/telegram.js';
import { t } from '../../lib/texts.js';
import { clinicNow, formatDate } from '../../lib/slots.js';

export default async function handler(req, res) {
  if (process.env.CRON_SECRET) {
    if (req.headers['authorization'] !== `Bearer ${process.env.CRON_SECRET}`) {
      return res.status(401).json({ ok: false, error: 'unauthorized' });
    }
  }

  // Завтрашняя дата в часовом поясе клиники.
  const tomorrow = clinicNow();
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  const dateStr = formatDate(tomorrow);

  const { data: bookings, error } = await supabase
    .from('bookings')
    .select('*, services(name), doctors(name)')
    .eq('date', dateStr)
    .eq('status', 'active');

  if (error) {
    console.error('[cron] запрос записей', error);
    return res.status(500).json({ ok: false, error: 'db error' });
  }

  let sent = 0;
  for (const b of bookings ?? []) {
    try {
      await sendMessage(b.telegram_user_id, t.reminder(b));
      sent++;
    } catch (e) {
      // Пациент мог заблокировать бота — это не повод останавливать рассылку.
      console.error('[cron] отправка', b.telegram_user_id, e);
    }
  }

  return res.status(200).json({ ok: true, date: dateStr, total: bookings?.length ?? 0, sent });
}
