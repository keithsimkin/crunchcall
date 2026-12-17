-- Recall bot jobs update cloud meetings. `failed` is a bot lifecycle outcome, not a user-set status.

alter table public.bot_jobs
  add column if not exists user_id uuid references auth.users (id) on delete set null;

alter table public.bot_jobs
  add column if not exists platform text;

alter table public.meetings drop constraint if exists meetings_status_check;

alter table public.meetings
  add constraint meetings_status_check
  check (status in ('draft', 'live', 'processing', 'ready', 'failed'));

comment on table public.bot_jobs is
  'Recall.ai bot lifecycle. Service role writes status from webhooks and links each job to a cloud meeting.';

comment on column public.meetings.status is
  'draft, live (bot joining or in the call), processing (call ended, transcript pending), ready, or failed.';
