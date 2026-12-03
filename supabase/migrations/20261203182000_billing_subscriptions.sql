-- Pro subscriptions (Dodo). Unlock one-time keys stay in license_orders.

create table if not exists public.billing_subscriptions (
  subscription_id text primary key,
  email text not null,
  user_id uuid references auth.users (id) on delete set null,
  plan_id text not null,
  status text not null default 'active',
  period_end bigint,
  updated_at bigint not null
);

create index if not exists billing_subscriptions_email_idx on public.billing_subscriptions (lower (email));

comment on table public.billing_subscriptions is
  'Active Pro plans from Dodo. Entitlements are exposed on /api/account; sync and bot are not implemented in the app yet.';

grant select on table public.billing_subscriptions to authenticated;

drop policy if exists "read own billing subscriptions" on public.billing_subscriptions;
create policy "read own billing subscriptions"
  on public.billing_subscriptions
  for select
  to authenticated
  using (
    lower (email) = lower ((select auth.jwt () ->> 'email'))
    or user_id = (select auth.uid ())
  );