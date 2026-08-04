// lib/slots.js
// Расписание: рабочие даты и свободные слоты конкретного врача.
//
// Главное отличие от «простого» бота записи: слот занимает не одну клетку,
// а интервал длиной с услугу. Поэтому проверяем именно ПЕРЕСЕЧЕНИЕ интервалов,
// а не совпадение времени начала.

import { config } from './config.js';
import { supabase } from './supabase.js';

// ── Время ────────────────────────────────────────────────────
export const toMinutes = (hhmm) => {
  const [h, m] = String(hhmm).split(':').map(Number);
  return h * 60 + m;
};

export const toHHMM = (min) =>
  `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;

// «Сейчас» в часовом поясе клиники.
// Приём: сдвигаем UTC на смещение клиники и дальше читаем UTC-поля этой даты —
// они уже соответствуют местному времени.
export function clinicNow() {
  return new Date(Date.now() + config.tzOffsetHours * 3600 * 1000);
}

// Date → 'YYYY-MM-DD'
export const formatDate = (d) => d.toISOString().slice(0, 10);

// День недели для строки даты: 0=вс … 6=сб
export function weekdayOf(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

// Клиника работает в этот день?
export const isWorkingDay = (dateStr) => config.workDays.includes(weekdayOf(dateStr));

// Ближайшие рабочие даты (воскресенья и прочие выходные пропускаем).
export function upcomingDates() {
  const base = clinicNow();
  const out = [];
  for (let i = 0; i < config.daysAhead && out.length < config.maxDateButtons; i++) {
    const d = new Date(base);
    d.setUTCDate(d.getUTCDate() + i);
    const s = formatDate(d);
    if (isWorkingDay(s)) out.push(s);
  }
  return out;
}

// ── Свободные слоты ──────────────────────────────────────────
//
// Логика намеренно разделена на две части:
//   computeFreeSlots — чистая функция (без обращения к базе), её легко проверить;
//   freeSlots        — обёртка: сходить в базу за занятыми приёмами и посчитать.

// busy — массив занятых интервалов [начало, конец) в минутах от полуночи.
// now  — «сейчас» в часовом поясе клиники (нужно, чтобы не предлагать прошедшее время).
export function computeFreeSlots({ busy, date, duration, now }) {
  if (!isWorkingDay(date)) return [];

  const open = toMinutes(config.workHours.start);
  const close = toMinutes(config.workHours.end);

  // Сегодня не предлагаем время, до которого осталось меньше minLeadMinutes.
  const isToday = date === formatDate(now);
  const earliest = isToday
    ? now.getUTCHours() * 60 + now.getUTCMinutes() + config.minLeadMinutes
    : 0;

  const out = [];
  // Приём должен целиком помещаться в рабочий день: start + duration <= close.
  for (let start = open; start + duration <= close; start += config.slotStepMinutes) {
    const end = start + duration;
    if (start < earliest) continue;
    // Два интервала пересекаются, если start < busyEnd && busyStart < end.
    const overlaps = busy.some(([bs, be]) => start < be && bs < end);
    if (!overlaps) out.push(toHHMM(start));
  }
  return out;
}

// Возвращает массив вида ['09:00','09:30',...] — время НАЧАЛА приёма,
// при котором услуга укладывается в рабочий день и не пересекается
// с уже назначенными приёмами этого врача.
export async function freeSlots(doctorId, date, duration) {
  if (!isWorkingDay(date)) return [];

  const { data: booked, error } = await supabase
    .from('bookings')
    .select('time, duration_minutes')
    .eq('doctor_id', doctorId)
    .eq('date', date)
    .eq('status', 'active');

  if (error) {
    console.error('[slots] ошибка запроса занятых слотов', error);
    return [];
  }

  const busy = (booked ?? []).map((b) => {
    const s = toMinutes(String(b.time).slice(0, 5));
    return [s, s + b.duration_minutes];
  });

  return computeFreeSlots({ busy, date, duration, now: clinicNow() });
}
