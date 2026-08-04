// lib/telegram.js
// Тонкая обёртка над Telegram Bot API: обычные HTTP-запросы, без фреймворков.

const TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const API = `https://api.telegram.org/bot${TOKEN}`;

// Базовый вызов любого метода Bot API.
async function call(method, payload) {
  const res = await fetch(`${API}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!data.ok) {
    // Не бросаем исключение на мелочи вроде «message is not modified»,
    // чтобы один сбой не ронял обработку всего апдейта.
    console.error(`[telegram] ${method}: ${data.description}`);
  }
  return data;
}

export function sendMessage(chatId, text, extra = {}) {
  return call('sendMessage', { chat_id: chatId, text, parse_mode: 'HTML', ...extra });
}

// Правим уже отправленное сообщение — так меню не плодит новые сообщения.
export function editMessageText(chatId, messageId, text, extra = {}) {
  return call('editMessageText', {
    chat_id: chatId,
    message_id: messageId,
    text,
    parse_mode: 'HTML',
    ...extra,
  });
}

// Гасит «часики» на нажатой inline-кнопке.
export function answerCallbackQuery(id, extra = {}) {
  return call('answerCallbackQuery', { callback_query_id: id, ...extra });
}

// Убирает reply-клавиатуру (ту, что с кнопкой «Отправить телефон»).
export function removeKeyboard(chatId, text) {
  return sendMessage(chatId, text, { reply_markup: { remove_keyboard: true } });
}

// Экранируем пользовательский ввод, чтобы имя/телефон не ломали HTML-разметку.
export function escapeHtml(str = '') {
  return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
