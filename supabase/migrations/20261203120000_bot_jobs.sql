-- Phase 2 spike: cloud meeting bot jobs (Recall.ai). Service role only.

create table if not exists public.bot_jobs (
  id uuid primary key default gen_random_uuid(),
  recall_bot_id text not null,
  meeting_url text not null,
  meeting_id text,
  workspace_id text,
  status_code text not null default 'scheduled',
  status_sub_code text,
  status_updated_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists bot_jobs_recall_bot_id_idx on public.bot_jobs (recall_bot_id);
create index if not exists bot_jobs_workspace_id_idx on public.bot_jobs (workspace_id)
  where workspace_id is not null;

comment on table public.bot_jobs is
  'Tracks Recall.ai bot lifecycle for optional cloud meeting capture (Phase 2 spike).';

revoke all on table public.bot_jobs from anon, authenticated;
grant all on table public.bot_jobs to service_role;