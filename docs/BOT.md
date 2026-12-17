# Cloud meeting bot (Phase 2 spike)

Optional **Recall.ai** integration for scheduling a cloud bot to join a meeting and tracking its lifecycle. This spike does not wire calendar auto-join, desktop sync, or product UI. The desktop app remains local-first and bot-free by default.

Recall is behind a small provider boundary in `supabase/functions/bot/recall.mjs` so another vendor can replace it later.

## How it works

1. A caller sends `POST /api/bot/schedule` with a meeting URL (and optional `meetingId` / `workspaceId` for your own bookkeeping).
2. The edge function calls Recall’s [Create Bot](https://docs.recall.ai/reference/bot_create) API (`POST /api/v1/bot/`) and inserts a row in `bot_jobs`.
3. Recall delivers bot status changes (joining, waiting room, recording, done, fatal, …) via Svix to `POST /api/bot/webhook`. We verify the Svix signature and update `bot_jobs.status_code`.

Configure the webhook URL in the [Recall webhooks dashboard](https://docs.recall.ai/docs/webhooks) for your region. Do not poll Recall for status; use webhooks only.

## Environment variables

Set these as Supabase function secrets (same project as `billing` / `redeem`):

| Variable | Required | Purpose |
| -------- | -------- | ------- |
| `RECALL_API_KEY` | Yes for schedule | Recall API token (`Authorization: Token …`) |
| `RECALL_WEBHOOK_SECRET` | Yes for webhooks | Svix signing secret from Recall (`whsec_…`) |
| `RECALL_API_BASE` | No | Default `https://api.recall.ai/api/v1`. Use a regional base if Recall assigns one. |
| `SUPABASE_URL` | Injected | Postgres REST |
| `SUPABASE_SERVICE_ROLE_KEY` | Injected | Writes `bot_jobs` |

If `RECALL_API_KEY` is unset, `POST /api/bot/schedule` responds with **503** and `{ "ok": false, "reason": "unconfigured" }`.

## API shapes

### `POST /api/bot/schedule`

Request:

```json
{
  "meetingUrl": "https://meet.google.com/xxx-yyyy-zzz",
  "meetingId": "optional-internal-id",
  "workspaceId": "optional-workspace-id"
}
```

Success **200**:

```json
{
  "ok": true,
  "jobId": "<uuid>",
  "recallBotId": "<recall-bot-id>",
  "status": "scheduled"
}
```

Errors: **400** invalid body / URL, **502** Recall error, **503** missing API key or Recall pool exhausted.

### `POST /api/bot/webhook`

Raw Recall/Svix payload. Success **200** body `ok`. **400** if signature or payload is invalid.

## Netlify redirects

`netlify.toml` proxies (same pattern as billing):

- `/api/bot/schedule` → `…/functions/v1/bot/api/bot/schedule`
- `/api/bot/webhook` → `…/functions/v1/bot/api/bot/webhook`

Public webhook URL for Recall: `https://annotated.click/api/bot/webhook`.

## Local test (curl)

With `supabase functions serve bot` and secrets set:

```bash
curl -sS -X POST http://127.0.0.1:54321/functions/v1/bot/api/bot/schedule \
  -H 'content-type: application/json' \
  -d '{"meetingUrl":"https://meet.google.com/abc-defg-hij","meetingId":"demo"}'
```

Webhook testing needs a valid Svix signature; run `bun test supabase/functions/bot/bot.test.mjs` for a signed example.

## Limitations

- **Waiting room**: Recall emits `bot.in_waiting_room` until the host admits the bot; recording may not start until admission.
- **Host permission**: `bot.recording_permission_denied` is possible on some platforms.
- **Calendar auto-join**: `supabase/functions/calendar-bot` calls `POST /api/bot/schedule` about two minutes before a meeting. See [`CALENDAR_BOT.md`](./CALENDAR_BOT.md).
- **Spike scope**: no transcript pull, no recording download.

## Deploy

```bash
supabase link --project-ref nnanwekmhkxcwxrbhtld
supabase db push
supabase secrets set \
  RECALL_API_KEY=… \
  RECALL_WEBHOOK_SECRET=whsec_…
supabase functions deploy bot
```

## Tests

```bash
bun test supabase/functions/bot/bot.test.mjs
```

Tests mock the Recall client and in-memory `bot_jobs` storage. They exercise schedule + signed webhook; they do not call live Recall or Supabase.