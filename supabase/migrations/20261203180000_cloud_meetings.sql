-- Phase 0–1 cloud meetings: workspaces, meetings, notes sync (stubs for recordings / bots).

create extension if not exists pgcrypto;

-- Profiles (one row per auth user when they use cloud features).
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  personal boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint workspaces_name_check check (char_length(name) between 1 and 120)
);

create table if not exists public.workspace_members (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null default 'member',
  created_at timestamptz not null default now(),
  primary key (workspace_id, user_id),
  constraint workspace_members_role_check check (role in ('owner', 'admin', 'member'))
);

create index if not exists workspace_members_user_idx on public.workspace_members (user_id);

create table if not exists public.meetings (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  client_id text,
  title text not null default '',
  status text not null default 'draft',
  started_at timestamptz,
  ended_at timestamptz,
  source text not null default '',
  people text[] not null default '{}',
  topics text[] not null default '{}',
  preview text not null default '',
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint meetings_status_check check (status in ('draft', 'live', 'processing', 'ready')),
  constraint meetings_client_id_check check (client_id is null or char_length(client_id) between 1 and 128)
);

create unique index if not exists meetings_workspace_client_idx
  on public.meetings (workspace_id, client_id)
  where client_id is not null;

create index if not exists meetings_workspace_updated_idx on public.meetings (workspace_id, updated_at desc);

create table if not exists public.utterances (
  id uuid primary key default gen_random_uuid(),
  meeting_id uuid not null references public.meetings (id) on delete cascade,
  client_id text,
  speaker text not null default '',
  you boolean not null default false,
  at_label text not null default '',
  text text not null,
  started_at bigint,
  ended_at bigint,
  seq integer not null default 0,
  created_at timestamptz not null default now(),
  constraint utterances_client_id_check check (client_id is null or char_length(client_id) between 1 and 128)
);

create unique index if not exists utterances_meeting_client_idx
  on public.utterances (meeting_id, client_id)
  where client_id is not null;

create index if not exists utterances_meeting_seq_idx on public.utterances (meeting_id, seq);

create table if not exists public.notes (
  meeting_id uuid primary key references public.meetings (id) on delete cascade,
  summary text not null default '',
  takeaways jsonb not null default '[]'::jsonb,
  markdown text not null default '',
  ask_json jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists public.action_items (
  id uuid primary key default gen_random_uuid(),
  meeting_id uuid not null references public.meetings (id) on delete cascade,
  client_id text,
  text text not null,
  owner text,
  due text,
  position integer not null default 0,
  created_at timestamptz not null default now(),
  constraint action_items_client_id_check check (client_id is null or char_length(client_id) between 1 and 128)
);

create unique index if not exists action_items_meeting_client_idx
  on public.action_items (meeting_id, client_id)
  where client_id is not null;

create index if not exists action_items_meeting_pos_idx on public.action_items (meeting_id, position);

create table if not exists public.recordings (
  id uuid primary key default gen_random_uuid(),
  meeting_id uuid not null references public.meetings (id) on delete cascade,
  storage_path text not null default '',
  duration_ms bigint,
  status text not null default 'pending',
  created_at timestamptz not null default now(),
  constraint recordings_status_check check (status in ('pending', 'ready', 'failed'))
);

create index if not exists recordings_meeting_idx on public.recordings (meeting_id);

create table if not exists public.calendar_connections (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  provider text not null,
  label text not null default '',
  config jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint calendar_connections_provider_check check (provider in ('google', 'outlook', 'ics', 'other'))
);

create index if not exists calendar_connections_user_idx on public.calendar_connections (user_id);

create table if not exists public.bot_join_policies (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  enabled boolean not null default false,
  rules jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists bot_join_policies_workspace_idx on public.bot_join_policies (workspace_id);

-- RLS helpers
create or replace function public.is_workspace_member(wid uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.workspace_members wm
    where wm.workspace_id = wid
      and wm.user_id = (select auth.uid())
  );
$$;

create or replace function public.meeting_workspace_id(mid uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select m.workspace_id from public.meetings m where m.id = mid;
$$;

revoke all on function public.is_workspace_member(uuid) from public;
grant execute on function public.is_workspace_member(uuid) to authenticated, service_role;

revoke all on function public.meeting_workspace_id(uuid) from public;
grant execute on function public.meeting_workspace_id(uuid) to authenticated, service_role;

alter table public.profiles enable row level security;
alter table public.workspaces enable row level security;
alter table public.workspace_members enable row level security;
alter table public.meetings enable row level security;
alter table public.utterances enable row level security;
alter table public.notes enable row level security;
alter table public.action_items enable row level security;
alter table public.recordings enable row level security;
alter table public.calendar_connections enable row level security;
alter table public.bot_join_policies enable row level security;

revoke all on table public.profiles from public, anon;
grant select, insert, update on table public.profiles to authenticated;
grant all on table public.profiles to service_role;

revoke all on table public.workspaces from public, anon;
grant select on table public.workspaces to authenticated;
grant all on table public.workspaces to service_role;

revoke all on table public.workspace_members from public, anon;
grant select on table public.workspace_members to authenticated;
grant all on table public.workspace_members to service_role;

revoke all on table public.meetings from public, anon;
grant select, insert, update, delete on table public.meetings to authenticated;
grant all on table public.meetings to service_role;

revoke all on table public.utterances from public, anon;
grant select, insert, update, delete on table public.utterances to authenticated;
grant all on table public.utterances to service_role;

revoke all on table public.notes from public, anon;
grant select, insert, update on table public.notes to authenticated;
grant all on table public.notes to service_role;

revoke all on table public.action_items from public, anon;
grant select, insert, update, delete on table public.action_items to authenticated;
grant all on table public.action_items to service_role;

revoke all on table public.recordings from public, anon;
grant select on table public.recordings to authenticated;
grant all on table public.recordings to service_role;

revoke all on table public.calendar_connections from public, anon;
grant select, insert, update, delete on table public.calendar_connections to authenticated;
grant all on table public.calendar_connections to service_role;

revoke all on table public.bot_join_policies from public, anon;
grant select on table public.bot_join_policies to authenticated;
grant all on table public.bot_join_policies to service_role;

drop policy if exists "profiles are self" on public.profiles;
create policy "profiles are self"
  on public.profiles
  for all
  to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

drop policy if exists "workspaces visible to members" on public.workspaces;
create policy "workspaces visible to members"
  on public.workspaces
  for select
  to authenticated
  using (public.is_workspace_member(id));

drop policy if exists "workspace members visible to peers" on public.workspace_members;
create policy "workspace members visible to peers"
  on public.workspace_members
  for select
  to authenticated
  using (public.is_workspace_member(workspace_id));

drop policy if exists "meetings in member workspaces" on public.meetings;
create policy "meetings in member workspaces"
  on public.meetings
  for all
  to authenticated
  using (public.is_workspace_member(workspace_id))
  with check (public.is_workspace_member(workspace_id));

drop policy if exists "utterances in member workspaces" on public.utterances;
create policy "utterances in member workspaces"
  on public.utterances
  for all
  to authenticated
  using (public.is_workspace_member(public.meeting_workspace_id(meeting_id)))
  with check (public.is_workspace_member(public.meeting_workspace_id(meeting_id)));

drop policy if exists "notes in member workspaces" on public.notes;
create policy "notes in member workspaces"
  on public.notes
  for all
  to authenticated
  using (public.is_workspace_member(public.meeting_workspace_id(meeting_id)))
  with check (public.is_workspace_member(public.meeting_workspace_id(meeting_id)));

drop policy if exists "action items in member workspaces" on public.action_items;
create policy "action items in member workspaces"
  on public.action_items
  for all
  to authenticated
  using (public.is_workspace_member(public.meeting_workspace_id(meeting_id)))
  with check (public.is_workspace_member(public.meeting_workspace_id(meeting_id)));

drop policy if exists "recordings in member workspaces" on public.recordings;
create policy "recordings in member workspaces"
  on public.recordings
  for select
  to authenticated
  using (public.is_workspace_member(public.meeting_workspace_id(meeting_id)));

drop policy if exists "calendar connections in member workspaces" on public.calendar_connections;
create policy "calendar connections in member workspaces"
  on public.calendar_connections
  for all
  to authenticated
  using (
    user_id = (select auth.uid())
    and public.is_workspace_member(workspace_id)
  )
  with check (
    user_id = (select auth.uid())
    and public.is_workspace_member(workspace_id)
  );

drop policy if exists "bot join policies in member workspaces" on public.bot_join_policies;
create policy "bot join policies in member workspaces"
  on public.bot_join_policies
  for select
  to authenticated
  using (public.is_workspace_member(workspace_id));