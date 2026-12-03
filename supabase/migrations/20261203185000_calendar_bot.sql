-- Calendar → bot auto-join (stub connections; policies filter which meetings get a scheduled bot).
-- Uses calendar_bot_* table names so it does not collide with cloud meetings calendar_connections / bot_join_policies.

create table if not exists public.calendar_bot_connections (
  connection_id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  provider text not null default 'google',
  account_email text not null,
  refresh_token_stub text not null default '',
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint calendar_bot_connections_provider_check check (provider in ('google')),
  constraint calendar_bot_connections_account_email_check check (char_length(account_email) between 3 and 254)
);

create index if not exists calendar_bot_connections_user_idx on public.calendar_bot_connections (user_id);

create table if not exists public.calendar_bot_join_policies (
  policy_id uuid primary key default gen_random_uuid(),
  connection_id uuid not null references public.calendar_bot_connections (connection_id) on delete cascade,
  kind text not null,
  config jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint calendar_bot_join_policies_kind_check check (
    kind in ('all', 'external_only', 'title_regex', 'skip_keywords')
  ),
  constraint calendar_bot_join_policies_connection_unique unique (connection_id)
);

create index if not exists calendar_bot_join_policies_connection_idx on public.calendar_bot_join_policies (connection_id);

alter table public.calendar_bot_connections enable row level security;
alter table public.calendar_bot_join_policies enable row level security;

revoke all on table public.calendar_bot_connections from public, anon;
revoke all on table public.calendar_bot_join_policies from public, anon;

grant select, insert, update, delete on table public.calendar_bot_connections to authenticated;
grant select, insert, update, delete on table public.calendar_bot_join_policies to authenticated;

grant select, insert, update, delete on table public.calendar_bot_connections to service_role;
grant select, insert, update, delete on table public.calendar_bot_join_policies to service_role;
