// lib/router.js
// Сердце бота: разбираем апдейт от Telegram и ведём диалог.
//
// Два типа апдейтов:
//   • message        — текст, контакт или команда /start
//   • callback_query — нажатие inline-кнопки
//
// Формат callback_data: "область:действие:аргумент".
// Аргумент склеиваем обратно через ':', чтобы не разорвать время «14:30».
//
// Сценарии записи два, и они сходятся в одной точке:
//   A. Услуга → врач (отфильтрованные по специализации) → дата → время → …
//   B. Врач → его услуги → дата → время → …            (врач уже выбран)

import { supabase } from './supabase.js';
import {
  sendMessage, editMessageText, answerCallbackQuery, removeKeyboard, escapeHtml,
} from './telegram.js';
import { config } from './config.js';
import { t, ruDate, hhmm, formatDuration, formatPrice } from './texts.js';
import { getSession, setSession, clearSession } from './session.js';
import { upcomingDates, freeSlots, clinicNow, formatDate } from './slots.js';
import { mainMenuKb, backKb, chunk } from './keyboards.js';

// ────────────────────────────────────────────────────────────
// ТОЧКА ВХОДА
// ────────────────────────────────────────────────────────────
export async function handleUpdate(update) {
  if (update.callback_query) return handleCallback(update.callback_query);
  if (update.message) return handleMessage(update.message);
}

// ────────────────────────────────────────────────────────────
// СООБЩЕНИЯ (текст / контакт / /start)
// ────────────────────────────────────────────────────────────
async function handleMessage(message) {
  const chatId = message.chat.id;
  const userId = message.from.id;

  // /start — сброс и приветствие
  if (message.text && message.text.trim().startsWith('/start')) {
    await clearSession(userId);
    return sendMessage(chatId, t.welcome(message.from.first_name), {
      reply_markup: mainMenuKb(),
    });
  }

  const session = await getSession(userId);

  // Ждём имя пациента
  if (session.step === 'awaiting_name' && message.text) {
    session.data.name = message.text.trim().slice(0, 100);
    await setSession(userId, 'awaiting_phone', session.data);
    return askPhone(chatId);
  }

  // Ждём телефон — пациент поделился контактом через кнопку
  if (session.step === 'awaiting_phone' && message.contact) {
    session.data.phone = message.contact.phone_number;
    await setSession(userId, 'confirming', session.data);
    await removeKeyboard(chatId, t.dataAccepted);
    return showConfirm(chatId, userId, session.data);
  }

  // Ждём телефон — пациент ввёл номер текстом
  if (session.step === 'awaiting_phone' && message.text) {
    const phone = message.text.trim();
    if (!isValidPhone(phone)) return sendMessage(chatId, t.invalidPhone);
    session.data.phone = phone;
    await setSession(userId, 'confirming', session.data);
    await removeKeyboard(chatId, t.dataAccepted);
    return showConfirm(chatId, userId, session.data);
  }

  // Всё остальное — мягко возвращаем в меню
  return sendMessage(chatId, t.useMenu, { reply_markup: mainMenuKb() });
}

// ────────────────────────────────────────────────────────────
// НАЖАТИЯ КНОПОК
// ────────────────────────────────────────────────────────────
async function handleCallback(cq) {
  const chatId = cq.message.chat.id;
  const messageId = cq.message.message_id;
  const userId = cq.from.id;

  const parts = cq.data.split(':');
  const area = parts[0];
  const action = parts[1];
  const arg = parts.slice(2).join(':');

  await answerCallbackQuery(cq.id); // гасим «часики»

  try {
    if (area === 'menu') {
      if (action === 'main')  return showMainMenu(chatId, messageId);
      if (action === 'book')  return startBooking(chatId, messageId, userId);
      if (action === 'docs')  return showDoctors(chatId, messageId);
      if (action === 'faq')   return showFaqList(chatId, messageId);
      if (action === 'my')    return showMyBookings(chatId, messageId, userId);
      if (action === 'about') return showAbout(chatId, messageId);
    }

    // Сценарий записи
    if (area === 'bk') {
      if (action === 'svc')     return pickService(chatId, messageId, userId, arg);
      if (action === 'doc')     return pickDoctor(chatId, messageId, userId, arg);
      if (action === 'redoc')   return backToDoctors(chatId, messageId, userId);
      if (action === 'dates')   return backToDates(chatId, messageId, userId);
      if (action === 'date')    return pickDate(chatId, messageId, userId, arg);
      if (action === 'time')    return pickTime(chatId, messageId, userId, arg, cq.from);
      if (action === 'nametg')  return useTelegramName(chatId, userId, cq.from);
      if (action === 'ok')      return confirmBooking(chatId, messageId, userId);
      if (action === 'cancel')  return cancelFlow(chatId, messageId, userId);
    }

    // Карточка врача / запись к конкретному врачу
    if (area === 'doc') {
      if (action === 'book') return startBookingWithDoctor(chatId, messageId, userId, arg);
      return showDoctorCard(chatId, messageId, action); // action = id врача
    }

    if (area === 'faq')    return showFaqAnswer(chatId, messageId, action);
    if (area === 'cancel') return cancelBooking(chatId, messageId, userId, action);
  } catch (e) {
    console.error('[callback]', cq.data, e);
    return sendMessage(chatId, t.genericError, { reply_markup: mainMenuKb() });
  }
}

// ════════════════════════════════════════════════════════════
// ЭКРАНЫ МЕНЮ
// ════════════════════════════════════════════════════════════
const showMainMenu = (chatId, messageId) =>
  editMessageText(chatId, messageId, t.menuTitle, { reply_markup: mainMenuKb() });

const showAbout = (chatId, messageId) =>
  editMessageText(chatId, messageId, t.about, {
    reply_markup: backKb(),
    disable_web_page_preview: true,
  });

// ════════════════════════════════════════════════════════════
// ЗАПИСЬ · сценарий A: услуга → врач → дата → время
// ════════════════════════════════════════════════════════════

// Шаг 1. Список услуг.
async function startBooking(chatId, messageId, userId) {
  await clearSession(userId); // начинаем с чистого листа

  const { data: services } = await supabase
    .from('services').select('*').eq('is_active', true).order('sort_order');

  if (!services?.length)
    return editMessageText(chatId, messageId, t.noServices, { reply_markup: backKb() });

  const list = services
    .map((s) => `• <b>${escapeHtml(s.name)}</b>\n  ${formatDuration(s.duration_minutes)} · ${formatPrice(s.price)}`)
    .join('\n\n');

  const kb = {
    inline_keyboard: [
      ...services.map((s) => [{ text: s.name, callback_data: `bk:svc:${s.id}` }]),
      [{ text: '⬅️ В меню', callback_data: 'menu:main' }],
    ],
  };
  return editMessageText(chatId, messageId, t.chooseService(list), { reply_markup: kb });
}

// Шаг 2. Услуга выбрана → сохраняем и показываем подходящих врачей.
// Если врач уже выбран (сценарий B) — сразу переходим к датам.
async function pickService(chatId, messageId, userId, serviceId) {
  const { data: service } = await supabase
    .from('services').select('*').eq('id', serviceId).single();

  if (!service)
    return editMessageText(chatId, messageId, t.genericError, { reply_markup: backKb() });

  const session = await getSession(userId);
  const data = {
    ...session.data,
    service: {
      id: service.id,
      name: service.name,
      price: service.price,
      duration_minutes: service.duration_minutes,
      spec: service.doctor_specialization,
    },
  };

  // Сценарий B: врач уже известен — пропускаем шаг выбора врача.
  if (data.doctor) {
    await setSession(userId, 'choosing_date', data);
    return showDates(chatId, messageId, data);
  }

  // Сценарий A: показываем врачей нужной специализации.
  return showDoctorsForService(chatId, messageId, userId, data);
}

// Список врачей, оказывающих выбранную услугу (фильтр по специализации).
// Вынесено отдельно, чтобы сюда же возвращала кнопка «Назад к врачам».
async function showDoctorsForService(chatId, messageId, userId, data) {
  const { data: doctors } = await supabase
    .from('doctors').select('*')
    .eq('is_active', true)
    .eq('specialization', data.service.spec)
    .order('sort_order');

  if (!doctors?.length)
    return editMessageText(chatId, messageId, t.noDoctorsForService, { reply_markup: backKb() });

  await setSession(userId, 'choosing_doctor', data);

  const list = doctors
    .map((d) => `• <b>${escapeHtml(d.name)}</b>\n  <i>${escapeHtml(d.title)}</i>`)
    .join('\n\n');

  const kb = {
    inline_keyboard: [
      ...doctors.map((d) => [{ text: d.name, callback_data: `bk:doc:${d.id}` }]),
      [{ text: '⬅️ Назад к услугам', callback_data: 'menu:book' }],
    ],
  };
  return editMessageText(chatId, messageId, t.chooseDoctor(data.service.name, list), {
    reply_markup: kb,
  });
}

// Кнопка «Назад к врачам» с экрана дат: убираем выбранного врача из черновика,
// иначе pickService снова проскочит шаг выбора и вернёт нас на даты.
async function backToDoctors(chatId, messageId, userId) {
  const session = await getSession(userId);
  if (!session.data?.service) return startBooking(chatId, messageId, userId);

  const data = { ...session.data };
  delete data.doctor;
  return showDoctorsForService(chatId, messageId, userId, data);
}

// Шаг 3. Врач выбран → показываем даты.
async function pickDoctor(chatId, messageId, userId, doctorId) {
  const { data: doctor } = await supabase
    .from('doctors').select('*').eq('id', doctorId).single();

  if (!doctor)
    return editMessageText(chatId, messageId, t.genericError, { reply_markup: backKb() });

  const session = await getSession(userId);
  const data = {
    ...session.data,
    doctor: { id: doctor.id, name: doctor.name, title: doctor.title, spec: doctor.specialization },
  };
  await setSession(userId, 'choosing_date', data);
  return showDates(chatId, messageId, data);
}

// Клавиатура дат (по 2 в ряд).
function showDates(chatId, messageId, data) {
  const buttons = upcomingDates().map((d) => ({
    text: ruDate(d),
    callback_data: `bk:date:${d}`,
  }));

  // «Назад» ведёт туда, откуда пришли: к услугам врача (B) или к списку врачей (A).
  const back = data.__doctorFirst
    ? { text: '⬅️ Назад к услугам', callback_data: `doc:book:${data.doctor.id}` }
    : { text: '⬅️ Назад к врачам', callback_data: 'bk:redoc' };

  return editMessageText(chatId, messageId, t.chooseDate(data.doctor.name), {
    reply_markup: { inline_keyboard: [...chunk(buttons, 2), [back]] },
  });
}

// Кнопка «назад к датам» с экрана времени.
async function backToDates(chatId, messageId, userId) {
  const session = await getSession(userId);
  if (!session.data?.doctor || !session.data?.service)
    return startBooking(chatId, messageId, userId);
  await setSession(userId, 'choosing_date', session.data);
  return showDates(chatId, messageId, session.data);
}

// Шаг 4. Дата выбрана → свободные слоты этого врача.
async function pickDate(chatId, messageId, userId, date) {
  const session = await getSession(userId);
  if (!session.data?.doctor || !session.data?.service)
    return editMessageText(chatId, messageId, t.sessionExpired, { reply_markup: mainMenuKb() });

  session.data.date = date;
  await setSession(userId, 'choosing_time', session.data);
  return showSlots(chatId, messageId, session.data);
}

async function showSlots(chatId, messageId, data) {
  const free = await freeSlots(data.doctor.id, data.date, data.service.duration_minutes);

  if (!free.length) {
    return editMessageText(chatId, messageId, t.noSlots(ruDate(data.date)), {
      reply_markup: { inline_keyboard: [[{ text: '⬅️ Выбрать другую дату', callback_data: 'bk:dates' }]] },
    });
  }

  const buttons = free.map((s) => ({ text: s, callback_data: `bk:time:${s}` }));
  return editMessageText(
    chatId, messageId,
    t.chooseTime(ruDate(data.date), data.service.duration_minutes),
    {
      reply_markup: {
        inline_keyboard: [
          ...chunk(buttons, 4), // по 4 слота в ряд
          [{ text: '⬅️ Назад к датам', callback_data: 'bk:dates' }],
        ],
      },
    },
  );
}

// Шаг 5. Время выбрано → спрашиваем имя.
async function pickTime(chatId, messageId, userId, time, from) {
  const session = await getSession(userId);
  if (!session.data?.doctor)
    return editMessageText(chatId, messageId, t.sessionExpired, { reply_markup: mainMenuKb() });

  // Пока пациент выбирал, слот могли занять — перепроверяем.
  const free = await freeSlots(session.data.doctor.id, session.data.date, session.data.service.duration_minutes);
  if (!free.includes(time)) return showSlots(chatId, messageId, session.data);

  session.data.time = time;
  await setSession(userId, 'awaiting_name', session.data);

  const tgName = [from.first_name, from.last_name].filter(Boolean).join(' ');
  const rows = [];
  if (tgName) rows.push([{ text: `👤 Использовать: ${tgName}`, callback_data: 'bk:nametg' }]);
  rows.push([{ text: '❌ Отмена', callback_data: 'bk:cancel' }]);

  return editMessageText(chatId, messageId, t.askName, { reply_markup: { inline_keyboard: rows } });
}

// Пациент согласился взять имя из профиля Telegram.
async function useTelegramName(chatId, userId, from) {
  const session = await getSession(userId);
  if (session.step !== 'awaiting_name') return; // защита от повторного нажатия

  session.data.name = [from.first_name, from.last_name].filter(Boolean).join(' ');
  await setSession(userId, 'awaiting_phone', session.data);
  return askPhone(chatId);
}

// Шаг 6. Телефон. Из профиля Telegram номер получить нельзя —
// только кнопкой request_contact, когда пользователь сам им делится.
function askPhone(chatId) {
  return sendMessage(chatId, t.askPhone, {
    reply_markup: {
      keyboard: [[{ text: '📱 Отправить мой номер', request_contact: true }]],
      resize_keyboard: true,
      one_time_keyboard: true,
    },
  });
}

// Шаг 7. Итоговое подтверждение (новым сообщением — до этого была reply-клавиатура).
async function showConfirm(chatId, userId, data) {
  await setSession(userId, 'confirming', data);
  return sendMessage(chatId, t.confirmSummary(data), {
    reply_markup: {
      inline_keyboard: [
        [{ text: '✅ Подтвердить запись', callback_data: 'bk:ok' }],
        [{ text: '❌ Отменить', callback_data: 'bk:cancel' }],
      ],
    },
  });
}

// Шаг 8. Подтверждение → запись в базу.
async function confirmBooking(chatId, messageId, userId) {
  const session = await getSession(userId);
  const d = session.data;

  if (session.step !== 'confirming' || !d?.service || !d?.doctor)
    return editMessageText(chatId, messageId, t.sessionExpired, { reply_markup: mainMenuKb() });

  // Последняя проверка перед вставкой.
  const free = await freeSlots(d.doctor.id, d.date, d.service.duration_minutes);
  if (!free.includes(d.time)) {
    await clearSession(userId);
    return editMessageText(chatId, messageId, t.slotTaken, { reply_markup: mainMenuKb() });
  }

  const { error } = await supabase.from('bookings').insert({
    service_id: d.service.id,
    doctor_id: d.doctor.id,
    date: d.date,
    time: d.time,
    duration_minutes: d.service.duration_minutes,
    patient_name: d.name,
    phone: d.phone,
    telegram_user_id: userId,
    status: 'active',
  });

  if (error) {
    // 23P01 — нарушение EXCLUDE-ограничения (приёмы пересеклись),
    // 23505 — нарушение уникальности. И то и другое = слот заняли в последний миг.
    if (error.code === '23P01' || error.code === '23505') {
      await clearSession(userId);
      return editMessageText(chatId, messageId, t.slotTaken, { reply_markup: mainMenuKb() });
    }
    console.error('[booking] insert', error);
    return editMessageText(chatId, messageId, t.genericError, { reply_markup: mainMenuKb() });
  }

  await clearSession(userId);
  await editMessageText(chatId, messageId, t.bookingDone(d), { reply_markup: mainMenuKb() });
  return notifyAdmin(t.adminNotification(d, userId));
}

// Отмена процесса записи (кнопка «Отмена» внутри сценария).
async function cancelFlow(chatId, messageId, userId) {
  await clearSession(userId);
  return editMessageText(chatId, messageId, t.bookingCancelledFlow, { reply_markup: mainMenuKb() });
}

// Сообщение администратору клиники.
async function notifyAdmin(text) {
  const adminId = process.env.ADMIN_CHAT_ID;
  if (!adminId) return; // не задан — просто пропускаем
  return sendMessage(adminId, text, { disable_web_page_preview: true });
}

// ════════════════════════════════════════════════════════════
// ВРАЧИ · сценарий B: врач → его услуги → дата → время
// ════════════════════════════════════════════════════════════
async function showDoctors(chatId, messageId) {
  const { data: doctors } = await supabase
    .from('doctors').select('*').eq('is_active', true).order('sort_order');

  if (!doctors?.length)
    return editMessageText(chatId, messageId, t.genericError, { reply_markup: backKb() });

  const kb = {
    inline_keyboard: [
      ...doctors.map((d) => [{ text: `${d.name} — ${d.title}`, callback_data: `doc:${d.id}` }]),
      [{ text: '⬅️ В меню', callback_data: 'menu:main' }],
    ],
  };
  return editMessageText(chatId, messageId, t.doctorsTitle, { reply_markup: kb });
}

// Карточка врача с кнопкой «записаться к нему».
async function showDoctorCard(chatId, messageId, doctorId) {
  const { data: doc } = await supabase.from('doctors').select('*').eq('id', doctorId).single();
  if (!doc) return showDoctors(chatId, messageId);

  return editMessageText(chatId, messageId, t.doctorCard(doc), {
    reply_markup: {
      inline_keyboard: [
        [{ text: '📅 Записаться к этому врачу', callback_data: `doc:book:${doc.id}` }],
        [{ text: '⬅️ К списку врачей', callback_data: 'menu:docs' }],
        [{ text: '🏠 В меню', callback_data: 'menu:main' }],
      ],
    },
  });
}

// Выбран врач из раздела «Наши врачи» → показываем только его услуги.
async function startBookingWithDoctor(chatId, messageId, userId, doctorId) {
  const { data: doc } = await supabase.from('doctors').select('*').eq('id', doctorId).single();
  if (!doc) return showDoctors(chatId, messageId);

  const { data: services } = await supabase
    .from('services').select('*')
    .eq('is_active', true)
    .eq('doctor_specialization', doc.specialization)
    .order('sort_order');

  if (!services?.length)
    return editMessageText(chatId, messageId, t.noServicesForDoctor, { reply_markup: backKb() });

  // Кладём врача в сессию заранее — шаг выбора врача потом пропустится.
  await setSession(userId, 'choosing_service', {
    doctor: { id: doc.id, name: doc.name, title: doc.title, spec: doc.specialization },
    __doctorFirst: true, // помним, что пришли «от врача» — для кнопки «назад»
  });

  const list = services
    .map((s) => `• <b>${escapeHtml(s.name)}</b>\n  ${formatDuration(s.duration_minutes)} · ${formatPrice(s.price)}`)
    .join('\n\n');

  const kb = {
    inline_keyboard: [
      ...services.map((s) => [{ text: s.name, callback_data: `bk:svc:${s.id}` }]),
      [{ text: '⬅️ К врачу', callback_data: `doc:${doc.id}` }],
    ],
  };
  return editMessageText(chatId, messageId, t.doctorServices(doc, list), { reply_markup: kb });
}

// ════════════════════════════════════════════════════════════
// FAQ
// ════════════════════════════════════════════════════════════
async function showFaqList(chatId, messageId) {
  const { data: faq } = await supabase.from('faq').select('*').order('sort_order').order('id');

  if (!faq?.length)
    return editMessageText(chatId, messageId, t.noFaq, { reply_markup: backKb() });

  const kb = {
    inline_keyboard: [
      ...faq.map((f) => [{ text: f.question, callback_data: `faq:${f.id}` }]),
      [{ text: '⬅️ В меню', callback_data: 'menu:main' }],
    ],
  };
  return editMessageText(chatId, messageId, t.faqTitle, { reply_markup: kb });
}

async function showFaqAnswer(chatId, messageId, faqId) {
  const { data: item } = await supabase.from('faq').select('*').eq('id', faqId).single();
  if (!item) return showFaqList(chatId, messageId);

  return editMessageText(chatId, messageId, t.faqAnswer(item), {
    reply_markup: {
      inline_keyboard: [
        [{ text: '⬅️ К вопросам', callback_data: 'menu:faq' }],
        [{ text: '🏠 В меню', callback_data: 'menu:main' }],
      ],
    },
  });
}

// ════════════════════════════════════════════════════════════
// МОИ ЗАПИСИ
// ════════════════════════════════════════════════════════════
async function showMyBookings(chatId, messageId, userId) {
  const today = formatDate(clinicNow());

  // services(name) и doctors(name) — подтягиваем связанные строки по внешним ключам.
  const { data: rows } = await supabase
    .from('bookings')
    .select('*, services(name), doctors(name)')
    .eq('telegram_user_id', userId)
    .eq('status', 'active')
    .gte('date', today)
    .order('date').order('time');

  if (!rows?.length)
    return editMessageText(chatId, messageId, t.noBookings, { reply_markup: backKb() });

  const kb = {
    inline_keyboard: [
      ...rows.map((b) => [{
        text: `❌ Отменить · ${ruDate(b.date)} ${hhmm(b.time)}`,
        callback_data: `cancel:${b.id}`,
      }]),
      [{ text: '⬅️ В меню', callback_data: 'menu:main' }],
    ],
  };
  return editMessageText(chatId, messageId, t.myBookings(rows), { reply_markup: kb });
}

// Отмена записи. Условия eq(...) гарантируют, что пациент отменяет только СВОЮ
// активную запись — чужой id в callback_data ничего не даст.
async function cancelBooking(chatId, messageId, userId, bookingId) {
  const { data: updated } = await supabase
    .from('bookings')
    .update({ status: 'cancelled' })
    .eq('id', bookingId)
    .eq('telegram_user_id', userId)
    .eq('status', 'active')
    .select('*, services(name), doctors(name)');

  // Сообщаем администратору, что слот освободился.
  if (updated?.length) await notifyAdmin(t.adminCancellation(updated[0]));

  return showMyBookings(chatId, messageId, userId);
}

// ════════════════════════════════════════════════════════════
// ВСПОМОГАТЕЛЬНОЕ
// ════════════════════════════════════════════════════════════
function isValidPhone(str) {
  return /^[\d+()\-\s]{5,20}$/.test(str);
}
