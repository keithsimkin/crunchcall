# Calendar bot auto-join (stub)

Phase 2 stubs the server path from a stored Google calendar connection to scheduling a meeting bot. No live Recall or Google token refresh yet — see `supabase/functions/calendar-bot/google.mjs`.

## Tables

| Table | Purpose |
| --- | --- |
| `calendar_bot_connections` | Per-user Google connection with `refresh_token_stub` (desktop token lands here later). |
| `bot_join_policies` | One policy row per connection (`unique (connection_id)`). |

## Policy model

| `kind` | Behavior |
| --- | --- |
| `all` | Schedule a bot for every upcoming event that has a meeting URL. |
| `external_only` | Only when the event has an attendee outside the organizer’s email domain (or fixture `external: true`). |
| `title_regex` | Only when `config.pattern` matches the title (optional `config.flags`, default `i`). |
| `skip_keywords` | Skip when the title contains any of `config.keywords` (case-insensitive). |

Example configs:

```json
{ "kind": "all", "config": {} }
```

```json
{ "kind": "external_only", "config": {} }
```

```json
{ "kind": "title_regex", "config": { "pattern": "standup|retro", "flags": "i" } }
```

```json
{ "kind": "skip_keywords", "config": { "keywords": ["focus", "lunch", "ooo"] } }
```

## Edge function

Deploy `supabase/functions/calendar-bot`. Set `BOT_SCHEDULE_URL` to the base URL that exposes `POST /api/bot/schedule`. That route now requires a Pro user’s bearer token (see `docs/BOT.md`). This tick does not send one, so a live call returns 401 until the worker forwards the account token. Without `BOT_SCHEDULE_URL`, tick still returns filter results but scheduling returns `no_schedule_url` unless tests inject `scheduleBot`.

### Tick (fixtures)

```bash
curl -sS -X POST "https://<project>.supabase.co/functions/v1/calendar-bot/api/calendar-bot/tick" \
  -H "content-type: application/json" \
  -d '{
    "connectionId": "00000000-0000-4000-8000-000000000001",
    "events": [
      {
        "id": "evt-1",
        "title": "Customer demo",
        "start": "2026-12-03T18:00:00Z",
        "end": "2026-12-03T19:00:00Z",
        "hangoutLink": "https://meet.google.com/abc-defg-hij",
        "external": true
      }
    ]
  }'
```

### Upcoming (Google stub)

`GET /api/calendar-bot/upcoming?connectionId=<uuid>` returns `{ "events": [], "source": "stub" }` while `refresh_token_stub` starts with `stub:`.

`GET /api/calendar-bot/upcoming` with `Authorization: Bearer <supabase user jwt>` and no `connectionId` lists that user's enabled connections and the upcoming events on each (normalized, next 48 hours). No bearer and no `connectionId` returns `400 invalid`. A bad bearer returns `401 auth`.

Netlify proxies `/api/calendar-bot` and `/api/calendar-bot/*` to this function.

## Event fixtures

Tick accepts Google-shaped fields: `summary` or `title`, `hangoutLink`, `location`, `description`, `attendees`, `organizer`. Meeting URLs are parsed from those fields (Meet, Zoom, Teams, Webex).

## TODO

- OAuth: exchange `refresh_token_stub` for access tokens (desktop secret + PKCE parity with `docs/CALENDAR.md`).
- Google Calendar `events.list` for the next 48h.
- Wire `BOT_SCHEDULE_URL` to the production bot scheduler / Recall.