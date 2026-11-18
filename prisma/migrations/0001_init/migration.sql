-- Expense AI v2.0 Initial PostgreSQL Schema
-- Kept in sync with Supabase migration `init_expense_ai_schema`.

create type public.transaction_source as enum (
  'TELEGRAM_TEXT',
  'TELEGRAM_RECEIPT',
  'WEB_DASHBOARD'
);

create type public.transaction_status as enum (
  'PENDING',
  'CONFIRMED',
  'CANCELLED',
  'EXPIRED',
  'DELETED'
);

create type public.budget_period as enum (
  'MONTHLY'
);

create type public.ai_task_type as enum (
  'PARSE_TEXT',
  'SCAN_RECEIPT',
  'QA_INSIGHT',
  'MONTHLY_REPORT'
);

create type public.ai_log_status as enum (
  'SUCCESS',
  'VALIDATION_FAILED',
  'API_ERROR',
  'RATE_LIMITED'
);

create table public.users (
  id uuid primary key default gen_random_uuid(),
  telegram_user_id bigint unique,
  telegram_username text,
  email text unique,
  password_hash text,
  name text not null,
  timezone text not null default 'Asia/Jakarta',
  currency text not null default 'IDR',
  monthly_report_enabled boolean not null default true,
  budget_alert_enabled boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.users(id) on delete cascade,
  name text not null,
  slug text not null,
  icon text not null,
  color_token text not null default 'slate',
  is_system boolean not null default false,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

create index categories_user_id_idx on public.categories (user_id);
create index categories_slug_idx on public.categories (slug);
create unique index categories_system_slug_uidx on public.categories (slug) where user_id is null;
create unique index categories_user_slug_uidx on public.categories (user_id, slug) where user_id is not null;

create table public.transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  category_id uuid not null references public.categories(id) on delete restrict,
  amount bigint not null check (amount > 0),
  currency text not null default 'IDR',
  description text not null,
  merchant text,
  transaction_date date not null,
  source public.transaction_source not null,
  status public.transaction_status not null default 'CONFIRMED',
  idempotency_key text unique,
  telegram_chat_id bigint,
  telegram_message_id bigint,
  receipt_path text,
  raw_items jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

create index transactions_user_status_date_idx
  on public.transactions (user_id, status, transaction_date desc);
create index transactions_confirmed_cat_date_idx
  on public.transactions (user_id, category_id, transaction_date desc)
  where status = 'CONFIRMED';
create index transactions_pending_created_idx
  on public.transactions (created_at)
  where status = 'PENDING';
create index transactions_category_id_idx
  on public.transactions (category_id);

create table public.budgets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  category_id uuid references public.categories(id) on delete cascade,
  amount bigint not null check (amount > 0),
  period public.budget_period not null default 'MONTHLY',
  month_key text check (month_key is null or month_key ~ '^\d{4}-\d{2}$'),
  alert_threshold_pct integer not null default 80 check (alert_threshold_pct between 1 and 100),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index budgets_user_cat_month_uidx
  on public.budgets (user_id, category_id, month_key) nulls not distinct;
create index budgets_category_id_idx
  on public.budgets (category_id);

create table public.ai_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.users(id) on delete set null,
  task_type public.ai_task_type not null,
  status public.ai_log_status not null,
  latency_ms integer not null check (latency_ms >= 0),
  token_usage integer,
  error_code text,
  created_at timestamptz not null default now()
);

create index ai_logs_user_created_idx
  on public.ai_logs (user_id, created_at desc);

create table public.bot_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  telegram_chat_id bigint not null,
  state text not null,
  target_transaction_id uuid references public.transactions(id) on delete cascade,
  source_message_id bigint,
  payload jsonb,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index bot_sessions_user_chat_uidx
  on public.bot_sessions (user_id, telegram_chat_id);
create index bot_sessions_target_tx_idx
  on public.bot_sessions (target_transaction_id);

create table public.budget_alert_deliveries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  category_id uuid references public.categories(id) on delete cascade,
  month_key text not null check (month_key ~ '^\d{4}-\d{2}$'),
  threshold_level integer not null check (threshold_level in (80, 100)),
  delivered_at timestamptz not null default now()
);

create unique index budget_alert_deliveries_uidx
  on public.budget_alert_deliveries (user_id, category_id, month_key, threshold_level) nulls not distinct;
create index budget_alert_deliveries_cat_idx
  on public.budget_alert_deliveries (category_id);

alter table public.users enable row level security;
alter table public.categories enable row level security;
alter table public.transactions enable row level security;
alter table public.budgets enable row level security;
alter table public.ai_logs enable row level security;
alter table public.bot_sessions enable row level security;
alter table public.budget_alert_deliveries enable row level security;

revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
