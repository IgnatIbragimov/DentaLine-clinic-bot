// lib/keyboards.js
// Переиспользуемые клавиатуры и мелкие помощники раскладки.

export const mainMenuKb = () => ({
  inline_keyboard: [
    [{ text: '📅 Записаться на приём', callback_data: 'menu:book' }],
    [{ text: '👨‍⚕️ Наши врачи', callback_data: 'menu:docs' }],
    [{ text: '❓ Популярные вопросы', callback_data: 'menu:faq' }],
    [{ text: '📋 Мои записи', callback_data: 'menu:my' }],
    [{ text: 'ℹ️ О клинике и контакты', callback_data: 'menu:about' }],
  ],
});

export const backKb = () => ({
  inline_keyboard: [[{ text: '⬅️ В меню', callback_data: 'menu:main' }]],
});

// Разбить массив кнопок по N в ряд (для дат и времени).
export function chunk(arr, size) {
  const rows = [];
  for (let i = 0; i < arr.length; i += size) rows.push(arr.slice(i, i + size));
  return rows;
}
