-- Phase 3 automation foundation: rules, run history, and integration credentials.
-- credentials_encrypted is a plaintext placeholder until a vault/KMS path exists.
-- Do not store production OAuth tokens here without application-level encryption.

create table if not exists public.integrations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  provider text not null,
  label text not null default '',
  config jsonb not null default '{}'::jsonb,
  credentials_encrypted text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint integrations_provider_check check (
    provider = any (array['slack', 'notion', 'linear', 'hubspot', 'webhook']::text[])
  ),
  constraint integrations_label_len check (char_length(label) <= 120)
);

comment on column public.integrations.credentials_encrypted is
  'Placeholder storage for tokens and secrets. Requires vault or field-level encryption before production.';

create index if not exists integrations_user_idx on public.integrations (user_id);
create index if not exists integrations_user_provider_idx on public.integrations (user_id, provider);

create table if not exists public.automation_rules (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null,
  enabled boolean not null default true,
  rule jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint automation_rules_name_len check (char_length(name) between 1 and 200),
  constraint automation_rules_rule_object check (jsonb_typeof(rule) = 'object')
);

create index if not exists automation_rules_user_idx on public.automation_rules (user_id);
create index if not exists automation_rules_user_enabled_idx on public.automation_rules (user_id, enabled);

create table if not exists public.automation_runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  rule_id uuid references public.automation_rules (id) on delete set null,
  meeting_id text not null,
  status text not null default 'pending',
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  finished_at timestamptz,
  constraint automation_runs_status_check check (
    status = any (array['pending', 'running', 'ok', 'partial', 'failed', 'skipped']::text[])
  ),
  constraint automation_runs_meeting_id_len check (char_length(meeting_id) between 1 and 128)
);

create index if not exists automation_runs_user_idx on public.automation_runs (user_id);
create index if not exists automation_runs_meeting_idx on public.automation_runs (meeting_id);
create index if not exists automation_runs_rule_idx on public.automation_runs (rule_id);

alter table public.integrations enable row level security;
alter table public.automation_rules enable row level security;
alter table public.automation_runs enable row level security;

revoke all on table public.integrations from public, anon;
revoke all on table public.automation_rules from public, anon;
revoke all on table public.automation_runs from public, anon;

grant select, insert, update, delete on table public.integrations to authenticated;
grant select, insert, update, delete on table public.automation_rules to authenticated;
grant select on table public.automation_runs to authenticated;

grant all on table public.integrations to service_role;
grant all on table public.automation_rules to service_role;
grant all on table public.automation_runs to service_role;

create policy "integrations own row"
  on public.integrations
  for all
  to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy "automation rules own row"
  on public.automation_rules
  for all
  to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy "automation runs read own"
  on public.automation_runs
  for select
  to authenticated
  using (user_id = (select auth.uid()));