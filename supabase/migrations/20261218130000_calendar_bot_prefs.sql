-- Per-event auto-join choice and a record of bots already scheduled for an event.

create table if not exists public.calendar_bot_event_prefs (
  preference_id uuid primary key default gen_random_uuid(),
  connection_id uuid not null references public.calendar_bot_connections (connection_id) on delete cascade,
  event_id text not null,
  preference text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint calendar_bot_event_prefs_event_id_check check (char_length(event_id) between 1 and 1024),
  constraint calendar_bot_event_prefs_preference_check check (preference in ('bot', 'desktop', 'skip')),
  constraint calendar_bot_event_prefs_connection_event_unique unique (connection_id, event_id)
);

create index if not exists calendar_bot_event_prefs_connection_idx
  on public.calendar_bot_event_prefs (connection_id);

create table if not exists public.calendar_bot_dispatches (
  dispatch_id uuid primary key default gen_random_uuid(),
  connection_id uuid not null references public.calendar_bot_connections (connection_id) on delete cascade,
  event_id text not null,
  meeting_url text not null,
  scheduled_at timestamptz not null default now(),
  constraint calendar_bot_dispatches_event_id_check check (char_length(event_id) between 1 and 1024),
  constraint calendar_bot_dispatches_meeting_url_check check (char_length(meeting_url) between 8 and 2048),
  constraint calendar_bot_dispatches_connection_event_unique unique (connection_id, event_id)
);

create index if not exists calendar_bot_dispatches_connection_idx
  on public.calendar_bot_dispatches (connection_id);

alter table public.calendar_bot_event_prefs enable row level security;
alter table public.calendar_bot_dispatches enable row level security;

revoke all on table public.calendar_bot_event_prefs from public, anon;
revoke all on table public.calendar_bot_dispatches from public, anon;

grant select, insert, update, delete on table public.calendar_bot_event_prefs to authenticated;
grant select, insert, update, delete on table public.calendar_bot_event_prefs to service_role;
grant select, insert, update, delete on table public.calendar_bot_dispatches to service_role;

create policy "event prefs via own connection"
  on public.calendar_bot_event_prefs
  for all
  to authenticated
  using (
    exists (
      select 1
      from public.calendar_bot_connections as connection
      where connection.connection_id = calendar_bot_event_prefs.connection_id
        and connection.user_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1
      from public.calendar_bot_connections as connection
      where connection.connection_id = calendar_bot_event_prefs.connection_id
        and connection.user_id = auth.uid()
    )
  );
