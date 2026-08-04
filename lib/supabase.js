// lib/supabase.js
// Один клиент Supabase на всё приложение.
// Ключ service_role даёт серверу полный доступ (обходит RLS) — держать его
// можно ТОЛЬКО на сервере, никогда не отдавать в браузер.

import { createClient } from '@supabase/supabase-js';

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!url || !key) {
  console.warn('[supabase] не заданы SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY');
}

export const supabase = createClient(url, key, {
  auth: { persistSession: false }, // серверу не нужны пользовательские сессии
});
