// lib/texts.js
// ★ ФАЙЛ №2 ДЛЯ АДАПТАЦИИ ПОД КЛИЕНТА ★
// Все тексты сообщений собраны здесь. Данные клиники — в config.js,
// врачи/услуги/FAQ — в таблицах Supabase. Код трогать не нужно.

import { escapeHtml } from './telegram.js';
import { config } from './config.js';

// ── Форматирование ───────────────────────────────────────────
const WEEKDAYS = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];
const MONTHS = ['января','февраля','марта','апреля','мая','июня',
                'июля','августа','сентября','октября','ноября','декабря'];

// '2026-08-12' → 'ср, 12 августа'
export function ruDate(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return `${WEEKDAYS[dt.getUTCDay()]}, ${d} ${MONTHS[m - 1]}`;
}

// 45 → '45 мин', 60 → '1 ч', 90 → '1 ч 30 мин'
export function formatDuration(min) {
  const h = Math.floor(min / 60), m = min % 60;
  if (h && m) return `${h} ч ${m} мин`;
  if (h) return `${h} ч`;
  return `${m} мин`;
}

// 5200 → '5 200 ₽'
export function formatPrice(price) {
  return `${Number(price).toLocaleString('ru-RU')} ${config.currency}`;
}

// 'HH:MM:SS' → 'HH:MM'
export const hhmm = (t) => String(t).slice(0, 5);

// ── Тексты ───────────────────────────────────────────────────
export const t = {
  // Приветствие по /start. Второй вариант, покороче, лежит рядом — см. welcomeShort.
  welcome: (firstName) =>
    `Добро пожаловать в бот стоматологии «<b>${config.clinicShort}</b>»! 🦷\n\n` +
    `Мы лечим спокойно и без спешки: сначала объясняем, что происходит с зубом ` +
    `и сколько это будет стоить, — и только потом беремся за работу.\n\n` +
    `Здесь можно записаться на приём за минуту, познакомиться с врачами, ` +
    `узнать цены и найти ответы на частые вопросы.\n\n` +
    `Рады видеть вас${firstName ? ', ' + escapeHtml(firstName) : ''}! Чем можем помочь?`,

  // Запасной вариант — суше и короче. Чтобы включить, переименуйте его в welcome,
  // а текущий welcome — в welcomeLong.
  welcomeShort: (firstName) =>
    `Здравствуйте${firstName ? ', ' + escapeHtml(firstName) : ''}! 🦷\n\n` +
    `Это бот стоматологии «<b>${config.clinicShort}</b>».\n\n` +
    `Здесь можно записаться на приём за минуту — выбрать врача, удобный день ` +
    `и время. Без звонков и ожидания на линии.\n\n` +
    `С чего начнём?`,

  menuTitle: `🦷 <b>${config.clinicName}</b>\nВыберите раздел:`,

  // ── Запись ──
  chooseService: (list) =>
    `📅 <b>Выберите услугу:</b>\n\n${list}\n\n` +
    `<i>После выбора услуги покажу врачей, которые её выполняют.</i>`,

  chooseDoctor: (serviceName, list) =>
    `Услуга: <b>${escapeHtml(serviceName)}</b>\n\n` +
    `👨‍⚕️ <b>Выберите врача:</b>\n\n${list}`,

  noDoctorsForService:
    'К сожалению, сейчас нет свободного врача по этой услуге. ' +
    'Попробуйте выбрать другую или позвоните нам — подберём вариант.',

  chooseDate: (doctorName) =>
    `Врач: <b>${escapeHtml(doctorName)}</b>\n\n📆 <b>Выберите дату приёма:</b>`,

  chooseTime: (dateStr, duration) =>
    `Дата: <b>${dateStr}</b>\n` +
    `Длительность приёма: <b>${formatDuration(duration)}</b>\n\n` +
    `🕒 <b>Выберите время:</b>`,

  noSlots: (dateStr) =>
    `На <b>${dateStr}</b> у этого врача свободного времени нет 😔\n` +
    `Выберите другую дату.`,

  askName: 'Как вас зовут? Напишите имя сообщением или возьмите имя из Telegram 👇',

  askPhone:
    'Оставьте номер телефона — администратор позвонит, если что-то изменится.\n\n' +
    'Нажмите кнопку ниже, чтобы отправить свой номер, или напишите его сообщением.',

  invalidPhone: 'Не похоже на номер телефона. Попробуйте ещё раз — например, +7 902 123-45-67.',

  dataAccepted: '✅ Данные приняты.',

  confirmSummary: (d) =>
    `<b>Проверьте запись:</b>\n\n` +
    `🦷 Услуга: <b>${escapeHtml(d.service.name)}</b>\n` +
    `👨‍⚕️ Врач: <b>${escapeHtml(d.doctor.name)}</b>\n` +
    `📅 Дата: <b>${ruDate(d.date)}</b>\n` +
    `🕒 Время: <b>${hhmm(d.time)}</b> (${formatDuration(d.service.duration_minutes)})\n` +
    `👤 Пациент: <b>${escapeHtml(d.name)}</b>\n` +
    `📞 Телефон: <b>${escapeHtml(d.phone)}</b>\n` +
    `💰 Стоимость: <b>${formatPrice(d.service.price)}</b>\n\n` +
    `Всё верно?`,

  bookingDone: (d) =>
    `Вы записаны! ✅\n\n` +
    `Ждём вас <b>${ruDate(d.date)}</b> в <b>${hhmm(d.time)}</b>.\n` +
    `Врач: <b>${escapeHtml(d.doctor.name)}</b>\n` +
    `Услуга: <b>${escapeHtml(d.service.name)}</b>\n\n` +
    `📍 ${config.contacts.address}\n` +
    `Приходите за 5–10 минут до приёма. Из документов нужен только паспорт.\n\n` +
    `Напомним о визите за день. Отменить запись можно в разделе «📋 Мои записи».`,

  bookingCancelledFlow: 'Запись отменена. Возвращаю в меню.',

  slotTaken:
    'Увы, это время только что заняли 😔\n' +
    'Начните запись заново и выберите другой слот — свободные ещё есть.',

  sessionExpired: 'Похоже, запись устарела. Начните заново из меню.',

  // Уведомление администратору
  adminNotification: (d, userId) =>
    `🔔 <b>Новая запись</b>\n\n` +
    `🦷 ${escapeHtml(d.service.name)}\n` +
    `👨‍⚕️ ${escapeHtml(d.doctor.name)}\n` +
    `📅 ${ruDate(d.date)} в ${hhmm(d.time)} (${formatDuration(d.service.duration_minutes)})\n` +
    `👤 ${escapeHtml(d.name)}\n` +
    `📞 ${escapeHtml(d.phone)}\n` +
    `💰 ${formatPrice(d.service.price)}\n` +
    `🆔 <a href="tg://user?id=${userId}">${userId}</a>`,

  adminCancellation: (b) =>
    `❌ <b>Пациент отменил запись</b>\n\n` +
    `🦷 ${escapeHtml(b.services?.name ?? 'услуга')}\n` +
    `👨‍⚕️ ${escapeHtml(b.doctors?.name ?? '—')}\n` +
    `📅 ${ruDate(b.date)} в ${hhmm(b.time)}\n` +
    `👤 ${escapeHtml(b.patient_name)} · ${escapeHtml(b.phone)}`,

  // Напоминание за день (cron)
  reminder: (b) =>
    `⏰ <b>Напоминание о приёме</b>\n\n` +
    `Завтра, <b>${ruDate(b.date)}</b> в <b>${hhmm(b.time)}</b>, ` +
    `вас ждёт ${escapeHtml(b.doctors?.name ?? 'врач')}.\n` +
    `Услуга: ${escapeHtml(b.services?.name ?? '—')}\n\n` +
    `📍 ${config.contacts.address}\n` +
    `☎️ ${config.contacts.phone}\n\n` +
    `Если планы изменились — отмените запись в разделе «📋 Мои записи», ` +
    `чтобы мы освободили время для другого пациента.`,

  // ── Врачи ──
  doctorsTitle: '👨‍⚕️ <b>Наши врачи</b>\n\nВыберите врача, чтобы посмотреть подробнее:',
  doctorCard: (doc) =>
    `👨‍⚕️ <b>${escapeHtml(doc.name)}</b>\n` +
    `<i>${escapeHtml(doc.title)}</i>\n\n` +
    `${escapeHtml(doc.description)}`,
  doctorServices: (doc, list) =>
    `Врач: <b>${escapeHtml(doc.name)}</b>\n\n` +
    `Выберите услугу:\n\n${list}`,
  noServicesForDoctor: 'У этого врача пока нет услуг, доступных для онлайн-записи.',

  // ── FAQ ──
  faqTitle: '❓ <b>Популярные вопросы</b>\n\nВыберите вопрос:',
  faqAnswer: (item) => `❓ <b>${escapeHtml(item.question)}</b>\n\n${escapeHtml(item.answer)}`,

  // ── Мои записи ──
  myBookings: (rows) =>
    `📋 <b>Ваши записи:</b>\n\n` +
    rows
      .map(
        (b) =>
          `• <b>${ruDate(b.date)}</b> в <b>${hhmm(b.time)}</b>\n` +
          `  ${escapeHtml(b.services?.name ?? 'услуга')} — ${escapeHtml(b.doctors?.name ?? '')}`,
      )
      .join('\n\n') +
    `\n\nЧтобы отменить — нажмите кнопку ниже.`,
  noBookings: 'У вас пока нет активных записей.\nНажмите «📅 Записаться на приём», чтобы выбрать время.',
  bookingCancelled: 'Запись отменена. Время освободилось для других пациентов.',

  // ── О клинике ──
  about:
    `ℹ️ <b>${config.clinicName}</b>\n\n` +
    `${config.about}\n\n` +
    `📍 <b>Адрес:</b> ${config.contacts.address}\n` +
    `🕒 <b>Часы работы:</b> ${config.contacts.hours}\n` +
    `☎️ <b>Телефон:</b> ${config.contacts.phone}\n\n` +
    `<i>При острой боли лучше позвонить — стараемся принять в день обращения.</i>`,

  // ── Служебное ──
  useMenu: 'Пользуйтесь кнопками меню 👇',
  noServices: 'Услуги пока не добавлены. Загляните позже.',
  noFaq: 'Вопросы пока не добавлены.',
  genericError: 'Что-то пошло не так. Попробуйте ещё раз или начните заново — /start',
};
