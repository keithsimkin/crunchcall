-- Staging table for meeting imports until the on-cloud meetings schema lands.
create table if not exists public.import_batches (
  id uuid primary key default gen_random_uuid(),
  provider text not null check (provider in ('fathom', 'fireflies', 'granola', 'readai')),
  external_id text not null,
  received_at timestamptz not null default now(),
  status text not null default 'staged' check (status in ('staged', 'applied', 'failed')),
  normalized jsonb not null,
  raw_sha256 text,
  unique (provider, external_id)
);

create index if not exists import_batches_received_at_idx on public.import_batches (received_at desc);