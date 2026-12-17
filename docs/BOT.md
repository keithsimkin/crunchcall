# Cloud meeting bot

Pro users can send an **Annotated** bot to a Google Meet, Zoom, or Teams link. Recall.ai joins the call. This app stores the bot lifecycle on `bot_jobs`, mirrors it onto the cloud `meetings` row, and writes the transcript into `utterances` when the call is done.

Local WASAPI capture is unchanged. The bot is an extra path for a signed-in Pro account. It does not replace on-PC listening.

Recall stays behind `supabase/functions/bot/recall.mjs`.

## How it works

1. Settings → Cloud in the desktop app pastes a meeting link and `POST`s `/api/bot/schedule` with the signed-in account token.
2. The function requires an active Pro row in `billing_subscriptions` (`entitlements.bot` from the billing account helper). Unlock alone is not enough.
3. It creates a cloud meeting (`source = bot`) in the caller’s workspace, or reuses one when `meetingId` is that meeting’s id or an existing client id. Recall metadata is `meetingId`, `workspaceId`, and `userId`.
4. It calls Recall [Create Bot](https://docs.recall.ai/reference/bot_create) (`POST /api/v1/bot/`) with the meeting URL, bot name `Annotated`, and a streaming transcript config (`recallai_streaming`, English).
5. A `bot_jobs` row stores the Recall bot id, meeting, workspace, user, and platform.
6. Recall sends Svix webhooks to `POST /api/bot/webhook`. The handler checks the signature and updates `bot_jobs.status_code`.
7. Meeting status follows the bot:
   - `joining_call`, waiting room, `in_call_not_recording`, `in_call_recording` → `live`
   - `call_ended` → `processing`
   - `fatal` → `failed`
   - `done` → `processing`, then the transcript is pulled
8. On `bot.done`, `analysis_done`, or `transcript.done` the function loads the transcript from Recall (`GET /bot/{id}/transcript/`, or the recording’s transcript download URL). Utterances are replaced for that meeting and the meeting becomes `ready`.
9. If the transcript is not ready yet, the function asks Recall for an async transcript (`recallai_async`, language `auto`) and leaves the meeting `processing` until a later `transcript.done` webhook.

Do not poll Recall for status. Configure the webhook in the Recall dashboard for the region you use.

## Environment variables

Set these as Supabase function secrets (same project as `billing`):

| Variable | Required | Purpose |
| -------- | -------- | ------- |
| `RECALL_API_KEY` | Yes for schedule | Recall API token. Sent as `Authorization: Token …`. |
| `RECALL_WEBHOOK_SECRET` | Yes for webhooks | Svix signing secret from the Recall webhook dashboard. |
| `RECALL_API_BASE` | No | Default `https://api.recall.ai/api/v1`. Set a regional base when Recall assigns one. |
| `SUPABASE_URL` | Injected | Postgres REST and Auth. |
| `SUPABASE_SERVICE_ROLE_KEY` | Injected | Writes `bot_jobs`, `meetings`, and `utterances`. |

If `RECALL_API_KEY` is unset, `POST /api/bot/schedule` responds with **503** and `{ "ok": false, "reason": "unconfigured" }`.

Apply `supabase/migrations/20261218120000_bot_meeting_status.sql` before deploying this function. It records the scheduling user on `bot_jobs` and allows meeting status `failed`.

## API shapes

### `POST /api/bot/schedule`

`Authorization: Bearer <supabase access token>` for a user with an active Pro subscription.

```json
{
  "meetingUrl": "https://meet.google.com/xxx-yyyy-zzz",
  "meetingId": "optional-cloud-meeting-or-client-id",
  "workspaceId": "optional-workspace-uuid"
}
```

`meetingUrl` must be `https` on Google Meet (`meet.google.com`), Zoom (`zoom.us`, `zoom.com`, `zoomgov.com`), or Teams (`teams.microsoft.com`, `teams.live.com`).

Success **200**:

```json
{
  "ok": true,
  "jobId": "<uuid>",
  "recallBotId": "<recall-bot-id>",
  "meetingId": "<cloud-meeting-id>",
  "workspaceId": "<workspace-id>",
  "status": "scheduled"
}
```

Errors:

| Status | `reason` | When |
| ------ | -------- | ---- |
| 400 | `invalid` / `meeting_url` / `workspace` | Bad body, unsupported link, or workspace id. |
| 401 | `auth` | Missing or unknown account token. |
| 403 | `entitlement` / `workspace` | No active Pro subscription, or the user is not in the workspace. |
| 404 | `meeting` | `meetingId` is a uuid that is not a meeting. |
| 502 | `recall` / `unavailable` | Recall or Postgres failed. |
| 503 | `unconfigured` / `pool_exhausted` | Missing API key, or Recall returned 507. |

### `POST /api/bot/webhook`

Raw Recall/Svix payload. Success **200** body `ok`. **400** if the signature or payload is invalid. **503** body `retry` when Recall’s transcript fetch should be retried.

Handled codes include `joining_call`, `in_call_not_recording`, `in_call_recording`, `done`, and `fatal` (plus the `bot.*` / `transcript.done` event names Recall sends for those).

## Netlify redirects

`netlify.toml` proxies (same pattern as billing):

- `/api/bot/schedule` → `…/functions/v1/bot/api/bot/schedule`
- `/api/bot/webhook` → `…/functions/v1/bot/api/bot/webhook`

Public webhook URL for Recall: `https://annotated.click/api/bot/webhook`.

## Desktop

Settings → Cloud shows a meeting-link field when the Windows app can sign in. **Send bot** calls `scheduleMeetingBot` in `src/features/bot/schedule.ts`. The same screen can turn on calendar auto-join, which calls this schedule route about two minutes before a meeting. The Listening settings and WASAPI loopback path are not part of this request.

## Local test

```bash
bun test supabase/functions/bot/bot.test.mjs src/features/bot/schedule.test.ts
```

Tests mock Recall HTTP and an in-memory store. They do not call live Recall or Supabase.

Webhook curls need a valid Svix signature. The unit test signs a sample with the test secret.

## Limitations

- The host may have to admit the bot from the waiting room (`in_waiting_room`). Recording may not start until then. `recording_permission_denied` can still happen.
- Streaming transcription requested at create time is English. The async fallback uses automatic language detection.
- The transcript is text in `utterances`. Audio and video files are not copied into Storage.
- Bot minutes are not metered yet. The gate is active Pro, not a minute cap.
- Calendar auto-join (`supabase/functions/calendar-bot`) calls `POST /api/bot/schedule` about two minutes before a meeting and sends that user's bearer token. See [`CALENDAR_BOT.md`](./CALENDAR_BOT.md).
- Webex links are not accepted.
- A ready meeting has utterances only. Notes and action items are not generated from the bot transcript here.
- A Recall outage after Create Bot can leave a `failed` draft meeting and an untracked bot.

## Deploy

```bash
supabase link --project-ref nnanwekmhkxcwxrbhtld
supabase db push
supabase secrets set RECALL_API_KEY=… RECALL_WEBHOOK_SECRET=…
supabase functions deploy bot
```

Use the real token and the Svix secret from the Recall dashboard. Do not commit them.
