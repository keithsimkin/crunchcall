-- Apply meeting imports onto cloud meetings and keep batch status per account.

alter table public.import_batches
  add column if not exists user_id uuid references auth.users (id) on delete set null,
  add column if not exists workspace_id uuid references public.workspaces (id) on delete set null,
  add column if not exists meeting_id uuid references public.meetings (id) on delete set null,
  add column if not exists owner_key text not null default 'anon',
  add column if not exists title text not null default '',
  add column if not exists utterance_count integer not null default 0,
  add column if not exists detail text;

alter table public.import_batches drop constraint if exists import_batches_provider_external_id_key;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'import_batches_owner_provider_external_key'
  ) then
    alter table public.import_batches
      add constraint import_batches_owner_provider_external_key
      unique (owner_key, provider, external_id);
  end if;
end $$;

create index if not exists import_batches_owner_received_idx
  on public.import_batches (owner_key, received_at desc);

alter table public.import_batches enable row level security;

revoke all on table public.import_batches from public, anon, authenticated;
grant all on table public.import_batches to service_role;
