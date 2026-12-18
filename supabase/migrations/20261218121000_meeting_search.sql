-- Phase 1: full-text search for cloud Ask. Called only by the meetings edge function (service role).

alter table public.utterances
  add column if not exists search_vector tsvector
  generated always as (to_tsvector('english', coalesce(speaker, '') || ' ' || coalesce(text, ''))) stored;

alter table public.notes
  add column if not exists search_vector tsvector
  generated always as (to_tsvector('english', coalesce(summary, '') || ' ' || coalesce(markdown, ''))) stored;

alter table public.meetings
  add column if not exists search_vector tsvector
  generated always as (to_tsvector('english', coalesce(title, '') || ' ' || coalesce(preview, ''))) stored;

create index if not exists utterances_search_idx on public.utterances using gin (search_vector);
create index if not exists notes_search_idx on public.notes using gin (search_vector);
create index if not exists meetings_search_idx on public.meetings using gin (search_vector);

create or replace function public.search_meeting_corpus(
  search_query text,
  workspace_ids uuid[],
  only_ref text default null
)
returns table (
  meeting_id uuid,
  client_id text,
  title text,
  utterance_id uuid,
  speaker text,
  at_label text,
  snippet text,
  rank real,
  kind text
)
language sql
stable
security definer
set search_path = ''
as $$
  with q as (
    select websearch_to_tsquery('english', left(coalesce(search_query, ''), 500)) as tsq
  ),
  scoped as (
    select m.id, m.client_id, m.title, m.preview, m.search_vector
    from public.meetings m
    where m.workspace_id = any (workspace_ids)
      and (
        only_ref is null
        or m.id::text = only_ref
        or m.client_id = only_ref
      )
  )
  select
    hits.meeting_id,
    hits.client_id,
    hits.title,
    hits.utterance_id,
    hits.speaker,
    hits.at_label,
    hits.snippet,
    hits.rank,
    hits.kind
  from (
    select
      s.id as meeting_id,
      s.client_id,
      s.title,
      u.id as utterance_id,
      u.speaker,
      u.at_label,
      ts_headline('english', u.text, q.tsq, 'MaxWords=24, MinWords=6, MaxFragments=1') as snippet,
      ts_rank(u.search_vector, q.tsq) as rank,
      'utterance'::text as kind
    from scoped s
    join public.utterances u on u.meeting_id = s.id
    cross join q
    where numnode(q.tsq) > 0
      and u.search_vector @@ q.tsq
    union all
    select
      s.id,
      s.client_id,
      s.title,
      null::uuid,
      ''::text,
      ''::text,
      ts_headline('english', n.summary, q.tsq, 'MaxWords=24, MinWords=6, MaxFragments=1'),
      ts_rank(n.search_vector, q.tsq),
      'notes'::text
    from scoped s
    join public.notes n on n.meeting_id = s.id
    cross join q
    where numnode(q.tsq) > 0
      and n.search_vector @@ q.tsq
    union all
    select
      s.id,
      s.client_id,
      s.title,
      null::uuid,
      ''::text,
      ''::text,
      ts_headline('english', s.title || ' ' || coalesce(s.preview, ''), q.tsq, 'MaxWords=24, MinWords=4, MaxFragments=1'),
      ts_rank(s.search_vector, q.tsq),
      'meeting'::text
    from scoped s
    cross join q
    where numnode(q.tsq) > 0
      and s.search_vector @@ q.tsq
  ) hits
  order by hits.rank desc
  limit 12;
$$;

revoke all on function public.search_meeting_corpus(text, uuid[], text) from public;
revoke all on function public.search_meeting_corpus(text, uuid[], text) from anon, authenticated;
grant execute on function public.search_meeting_corpus(text, uuid[], text) to service_role;
