// lib/session.js
// Состояние диалога (таблица sessions).
// В serverless нет процесса, который «помнит» пациента между сообщениями:
// каждый апдейт — новый запуск функции. Поэтому после каждого шага
// сохраняем черновик записи в базу, а на следующем — читаем обратно.

import { supabase } from './supabase.js';

// Прочитать сессию; если её нет — вернуть пустую заготовку.
export async function getSession(userId) {
  const { data } = await supabase
    .from('sessions')
    .select('*')
    .eq('telegram_user_id', userId)
    .maybeSingle();

  return data ?? { telegram_user_id: userId, step: 'idle', data: {} };
}

// Создать или обновить сессию.
export async function setSession(userId, step, data) {
  await supabase.from('sessions').upsert(
    { telegram_user_id: userId, step, data, updated_at: new Date().toISOString() },
    { onConflict: 'telegram_user_id' },
  );
}

// Сбросить диалог.
export const clearSession = (userId) => setSession(userId, 'idle', {});
