-- ============================================================================
--  СХЕМА БАЗЫ ДАННЫХ  ·  Бот записи в стоматологию «DentaLine»
--
--  Выполните скрипт целиком: Supabase → SQL Editor → New query → вставить → Run.
--  Создаёт 5 таблиц и наполняет их демо-данными (4 врача, 7 услуг, 7 вопросов).
--
--  ⚠ О ПЕРСОНАЛЬНЫХ ДАННЫХ (важно для реальной клиники):
--  здесь хранятся ТОЛЬКО организационные данные записи — имя, телефон,
--  выбранная услуга, врач, дата и время. Никаких диагнозов, жалоб, анамнеза
--  и прочих сведений о здоровье. Данные о здоровье — специальная категория
--  персональных данных (152-ФЗ), и требования к их хранению кратно строже.
--  Не добавляйте сюда поля вроде «комментарий к записи» со свободным текстом:
--  пациент напишет туда симптомы, и таблица станет медицинской.
-- ============================================================================

-- Нужно для ограничения «врач не может вести два приёма одновременно» (см. ниже).
create extension if not exists btree_gist;

-- ─────────────────────────────────────────────
-- 1. ВРАЧИ
--    specialization — код, по нему подбираются врачи под услугу.
-- ─────────────────────────────────────────────
create table if not exists public.doctors (
  id             bigint generated always as identity primary key,
  name           text    not null,                 -- ФИО
  specialization text    not null,                 -- код: therapist | hygienist | surgeon | orthodontist
  title          text    not null,                 -- как показывать пациенту: «Терапевт-стоматолог»
  description    text    not null,                 -- стаж и опыт, 1–2 предложения
  is_active      boolean not null default true,    -- временно скрыть врача, не удаляя
  sort_order     int     not null default 0,
  created_at     timestamptz not null default now()
);

-- ─────────────────────────────────────────────
-- 2. УСЛУГИ
--    doctor_specialization связывает услугу с типом врача,
--    который её оказывает. По этому полю бот фильтрует врачей на шаге 2.
-- ─────────────────────────────────────────────
create table if not exists public.services (
  id                     bigint generated always as identity primary key,
  name                   text          not null,
  duration_minutes       int           not null,   -- влияет на длину слота
  price                  numeric(10,2) not null,
  doctor_specialization  text          not null,   -- ссылается на doctors.specialization
  is_active              boolean       not null default true,
  sort_order             int           not null default 0,
  created_at             timestamptz   not null default now()
);

-- ─────────────────────────────────────────────
-- 3. ЗАПИСИ
--    duration_minutes дублируется из услуги намеренно: это «снимок» на момент
--    записи. Если завтра длительность услуги в прайсе поменяется, уже созданные
--    записи не поедут. Плюс без этого поля не построить ограничение по времени.
-- ─────────────────────────────────────────────
create table if not exists public.bookings (
  id               bigint generated always as identity primary key,
  service_id       bigint not null references public.services(id),
  doctor_id        bigint not null references public.doctors(id),
  date             date   not null,
  time             time   not null,
  duration_minutes int    not null,
  patient_name     text   not null,
  phone            text   not null,
  telegram_user_id bigint not null,
  status           text   not null default 'active'
                     check (status in ('active', 'cancelled')),
  created_at       timestamptz not null default now()
);

-- ⭐ ЗАЩИТА ОТ ДВОЙНОЙ ЗАПИСИ (главная страховка бота).
-- У одного врача два активных приёма не могут пересекаться по времени.
-- Приём занимает интервал [начало; начало + длительность).
-- Если два пациента одновременно жмут «Подтвердить» на пересекающиеся слоты,
-- второй INSERT упадёт с кодом 23P01, и бот покажет «время только что заняли».
alter table public.bookings drop constraint if exists bookings_no_overlap;
alter table public.bookings add constraint bookings_no_overlap
  exclude using gist (
    doctor_id with =,
    tsrange(
      ("date" + "time"),
      ("date" + "time") + make_interval(mins => duration_minutes)
    ) with &&
  ) where (status = 'active');

-- Быстрый поиск записей пациента и расписания врача на день.
create index if not exists bookings_user_idx   on public.bookings (telegram_user_id, status);
create index if not exists bookings_doctor_idx on public.bookings (doctor_id, date, status);

-- ─────────────────────────────────────────────
-- 4. ЧАСТЫЕ ВОПРОСЫ
-- ─────────────────────────────────────────────
create table if not exists public.faq (
  id         bigint generated always as identity primary key,
  question   text not null,     -- текст на кнопке
  answer     text not null,     -- разворачивается по нажатию
  sort_order int  not null default 0
);

-- ─────────────────────────────────────────────
-- 5. СЕССИИ ДИАЛОГА (техническая таблица)
--    Serverless-функция не живёт между запросами и не «помнит», на каком шаге
--    пациент. Поэтому черновик записи и текущий шаг храним здесь.
--    Строка на пользователя, перезаписывается.
-- ─────────────────────────────────────────────
create table if not exists public.sessions (
  telegram_user_id bigint primary key,
  step             text        not null default 'idle',
  data             jsonb       not null default '{}'::jsonb,
  updated_at       timestamptz not null default now()
);

-- ============================================================================
--  БЕЗОПАСНОСТЬ
--  Бот ходит в базу под ключом service_role, который обходит RLS.
--  Включаем RLS и НЕ создаём политик: публичный (anon) ключ тогда не сможет
--  прочитать ни одной строки, а сервер продолжит работать штатно.
-- ============================================================================
alter table public.doctors  enable row level security;
alter table public.services enable row level security;
alter table public.bookings enable row level security;
alter table public.faq      enable row level security;
alter table public.sessions enable row level security;

-- ============================================================================
--  ДЕМО-ДАННЫЕ  (всё вымышленное — замените под реальную клинику)
-- ============================================================================

insert into public.doctors (name, specialization, title, description, sort_order) values
  ('Ирина Валерьевна Соколова', 'therapist',    'Терапевт-стоматолог',
   'Стаж 9 лет. Лечение кариеса и эстетическая реставрация — восстанавливает форму и цвет зуба так, что пломба не выделяется.', 1),
  ('Анна Дмитриевна Ковалёва',  'hygienist',    'Гигиенист',
   'Стаж 6 лет. Профессиональная чистка и отбеливание. Работает бережно — подбирает режим под чувствительные зубы.', 2),
  ('Павел Андреевич Ершов',     'surgeon',      'Стоматолог-хирург',
   'Стаж 12 лет. Удаление зубов любой сложности и консультации по имплантации. Спокойно объясняет каждый этап до начала работы.', 3),
  ('Максим Игоревич Левченко',  'orthodontist', 'Ортодонт',
   'Стаж 8 лет. Брекет-системы и элайнеры для подростков и взрослых. На консультации показывает план лечения и сроки.', 4);

insert into public.services (name, duration_minutes, price, doctor_specialization, sort_order) values
  ('Консультация стоматолога',              20,   700, 'therapist',    1),
  ('Лечение кариеса (пломба)',              60,  5200, 'therapist',    2),
  ('Профессиональная чистка',               45,  4600, 'hygienist',    3),
  ('Отбеливание зубов',                     60, 14000, 'hygienist',    4),
  ('Удаление зуба',                         30,  3300, 'surgeon',      5),
  ('Консультация по имплантации',           30,   900, 'surgeon',      6),
  ('Консультация по брекетам и элайнерам',  40,   900, 'orthodontist', 7);

insert into public.faq (question, answer, sort_order) values
  ('Нужно ли что-то брать с собой на первый приём?',
   'Только паспорт — по нему оформим карту пациента. Если раньше делали снимки или лечились в другой клинике, возьмите их с собой: так врач быстрее поймёт картину. Больше ничего не нужно.',
   1),
  ('Можно ли перенести или отменить запись?',
   'Конечно. Откройте раздел «📋 Мои записи» и нажмите «Отменить» рядом с нужной, затем выберите новое время. Если до приёма осталось меньше двух часов, лучше позвоните — подберём вариант вручную.',
   2),
  ('Какие способы оплаты вы принимаете?',
   'Наличные, карта и перевод по СБП. Оплата после приёма. На лечение дороже 20 000 ₽ можно оформить рассрочку — расскажем на месте.',
   3),
  ('Делаете ли вы рентген на месте?',
   'Да, у нас свой радиовизиограф — прицельный снимок делаем прямо на приёме за пару минут. Ехать куда-то и возвращаться со снимком не придётся.',
   4),
  ('Есть ли скидка при первом посещении?',
   'Да, для новых пациентов первая консультация со скидкой, а при записи на лечение в тот же день скидка переходит на процедуру. Подробности уточните у администратора.',
   5),
  ('Работаете ли вы с полисом ДМС?',
   'Работаем с рядом страховых компаний. Уточните название вашей страховой у администратора по телефону — сразу скажем, попадаете ли вы под договор и что нужно от вас.',
   6),
  ('Что делать при острой зубной боли — можно ли записаться срочно?',
   'При острой боли не ждите свободного окна в боте — позвоните нам. Мы стараемся принять с острой болью в день обращения и держим для этого резерв в расписании.',
   7);
