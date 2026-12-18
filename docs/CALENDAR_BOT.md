# Calendar bot auto-join

The calendar-bot edge function reads Google Calendar and asks the meeting bot to join about two minutes before a call. Desktop Google sign-in is unchanged: the refresh token stays on the PC until the user turns auto-join on, then the main process sends it to this function. See [`CALENDAR.md`](./CALENDAR.md) for the OAuth client and [`BOT.md`](./BOT.md) for `POST /api/bot/schedule`.

## Tables

| Table | Purpose |
| --- | --- |
| `calendar_bot_connections` | Per-user Google connection. `refresh_token_stub` holds a real refresh token, or a `stub:` placeholder that lists no events. |
| `calendar_bot_join_policies` | One policy row per connection (`unique (connection_id)`). |
| `calendar_bot_event_prefs` | Per-event override: `bot`, `desktop`, or `skip`. |
| `calendar_bot_dispatches` | Events already sent to the bot, so a later tick does not schedule them again. |

## Policy model

| `kind` | Behavior |
| --- | --- |
| `all` | Schedule a bot for every upcoming event that has a meeting URL. |
| `external_only` | Only when the event has an attendee outside the organizer’s email domain (or fixture `external: true`). |
| `title_regex` | Only when `config.pattern` matches the title (optional `config.flags`, default `i`). |
| `skip_keywords` | Skip when the title contains any of `config.keywords` (case-insensitive). |

A saved per-event preference wins over the policy:

| Preference | Behavior |
| --- | --- |
| `bot` | Schedule when the event has a meeting URL. |
| `desktop` | Do not schedule a cloud bot. |
| `skip` | Do not schedule a cloud bot. |
| absent | Use the connection policy. |

The worker only calls the bot API when the event starts within about two minutes (and not more than three minutes ago). Earlier events come back as `before_lead` and wait for the next tick.

## Environment

Set these as Supabase function secrets. `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are injected.

| Variable | Required | Purpose |
| --- | --- | --- |
| `CRUNCHCALL_GOOGLE_CLIENT_SECRET` | Yes, to list a real calendar | Same desktop client secret as [`CALENDAR.md`](./CALENDAR.md). `GOOGLE_CLIENT_SECRET` is accepted as an alias. |
| `CRUNCHCALL_GOOGLE_CLIENT_ID` | No | Defaults to the public desktop client id. `GOOGLE_CLIENT_ID` is an alias. |
| `BOT_SCHEDULE_URL` | Yes, to create bots | Base URL of the bot function, for example `https://<project>.supabase.co/functions/v1/bot`. The worker POSTs `/api/bot/schedule` with the connection user's bearer token. |
| `CALENDAR_BOT_CRON_SECRET` | Recommended | When set, live ticks and `/worker` require header `x-calendar-bot-cron` (or `Authorization: Bearer` with the same value). Fixture ticks used in tests stay open. |

The Google client is the Desktop app client from [`CALENDAR.md`](./CALENDAR.md): Calendar API enabled, scope `https://www.googleapis.com/auth/calendar.readonly`, and the client secret present on refresh. Do not commit the secret.

```bash
supabase secrets set \
  CRUNCHCALL_GOOGLE_CLIENT_SECRET=… \
  BOT_SCHEDULE_URL=https://nnanwekmhkxcwxrbhtld.supabase.co/functions/v1/bot
supabase functions deploy calendar-bot
```

## Worker

`POST` or `GET /api/calendar-bot/worker` loads every enabled connection, lists the next 48 hours from Google Calendar, applies policies and per-event preferences, and schedules bots inside the lead window. Invoke it every minute from the Supabase dashboard (Edge Functions → calendar-bot → Schedules) or with curl:

```bash
curl -sS -X POST "https://<project>.supabase.co/functions/v1/calendar-bot/api/calendar-bot/worker" \
  -H "content-type: application/json" \
  -d '{}'
```

`runCalendarBotWorker(env)` is the same entrypoint for tests and a manual trigger.

`POST /api/calendar-bot/tick` is the same loop and still accepts a `connectionId` plus fixture `events` for tests. The worker path ignores fixtures.

`POST /api/bot/schedule` requires a Pro user's bearer token (see [`BOT.md`](./BOT.md)). The cron tick has no browser session, so the worker uses the service role to mint one for `calendar_bot_connections.user_id` (`GET /auth/v1/admin/users/{id}`, then `generate_link` and `verify`) and sends it as `Authorization`. The Google event id is `meetingId`, which the bot stores as the cloud meeting `client_id`. A missing token returns `no_user_token` and is not recorded as dispatched. Without `BOT_SCHEDULE_URL`, scheduling returns `no_schedule_url` unless tests inject `scheduleBot`.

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

A fixture an hour away is reported as `before_lead` and is not sent to the bot. Move `start` to within two minutes of the server clock to exercise scheduling.

### Upcoming

`GET /api/calendar-bot/upcoming?connectionId=<uuid>` returns `{ "events": [], "source": "stub" }` while `refresh_token_stub` is empty or starts with `stub:`. A real refresh token returns `{ "source": "google", "events": [...] }` after a token refresh. Missing client secret returns `google_unconfigured`. `invalid_grant` returns `google_reauth`.

`GET /api/calendar-bot/upcoming` with `Authorization: Bearer <supabase user jwt>` and no `connectionId` lists that user's enabled connections and the upcoming events on each (normalized, next 48 hours). No bearer and no `connectionId` returns `400 invalid`. A rejected bearer returns `401 unauthorized`; an auth service outage returns `503 unavailable`.

Netlify proxies `/api/calendar-bot` and `/api/calendar-bot/*` to this function.

### Connect and preferences

The desktop app calls these with the signed-in user's access token. Responses never include the refresh token.

`POST /api/calendar-bot/connect`

```json
{ "refreshToken": "1//…", "accountEmail": "you@annotated.click" }
```

`GET /api/calendar-bot/status`

`PUT /api/calendar-bot/preferences`

```json
{ "eventId": "google-event-id", "preference": "bot" }
```

`preference` is `bot`, `desktop`, `skip`, or `policy` (clears the override).

## Desktop

Settings → Cloud shows **Calendar auto-join**. If Google is not connected, the button starts the existing desktop Google sign-in and then registers the refresh token. On Calendar, each Google event has **Follow policy**, **Bot joins**, **Desktop only**, and **Skip**.

The desktop build needs `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (the same pair as Cloud sign-in) so the main process can reach this function. `CRUNCHCALL_CALENDAR_BOT_URL` overrides the function URL.

## Tests

```bash
bun test supabase/functions/calendar-bot/calendar-bot.test.mjs electron/calendar-auto-join.test.mjs src/features/calendar/autoJoin.test.ts
```

Google Calendar responses are mocked. Tests do not call live Google or Supabase.
