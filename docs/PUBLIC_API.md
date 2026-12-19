# Public API

HTTPS JSON API for meetings, ask, automations, and the meeting bot. The machine-readable spec is [`GET /api/openapi.json`](https://annotated.click/api/openapi.json) (static file [`public/api/openapi.json`](../public/api/openapi.json), also in [`docs/openapi.yaml`](openapi.yaml)).

Base URL: `https://annotated.click`

Send `Authorization: Bearer <supabase-user-access-token>` on meetings, ask, automations, rules, integrations, and hook subscribe. The webhook sample and this OpenAPI document are public. `POST /api/bot/schedule` does not check the bearer token in this spike; it only runs when `RECALL_API_KEY` is set. The CLI reads the user token from `ANNOTATED_TOKEN`. See [`docs/CLI.md`](CLI.md).

| Method | Path | What it does |
| --- | --- | --- |
| `GET` | `/api/meetings?workspaceId=` | List cloud meetings, newest first. Omitting `workspaceId` uses the personal workspace. |
| `GET` | `/api/meetings/:id` | One meeting plus `notes`, `utterances`, and `actionItems`. `:id` is the cloud UUID. |
| `POST` | `/api/meetings/ask` | Answer a question over cloud meetings. Body: `{ "question", "meetingId"?, "workspaceId"? }`. |
| `POST` | `/api/automations/run` | Run enabled rules. Body: `{ "meetingId", "event"?: "meeting.ready", "meeting"? }`. |
| `POST` | `/api/bot/schedule` | Schedule a Recall bot. Body: `{ "meetingUrl": "https://…" }`. |
| `POST` | `/api/hooks/subscribe` | Register a Zapier or Make REST Hook. |
| `DELETE` | `/api/hooks/subscribe/:id` | Remove that hook and its rule. |
| `GET` | `/api/hooks/sample` | Static `meeting.ready` example. `?zapier=1` returns a bare array. |

Ask returns `{ "ok": true, "text", "source", "mode", "model", "citations" }`. Without a writer key the answer is extractive. Details: [`docs/MEETINGS_API.md`](MEETINGS_API.md).

`POST /api/automations/run` delivers Zapier, Make, and generic webhooks. The outbound body and `X-Annotated-Signature` header are in [`docs/ZAPIER.md`](ZAPIER.md) and [`docs/MAKE.md`](MAKE.md). Rule CRUD is in [`docs/AUTOMATIONS.md`](AUTOMATIONS.md).

`POST /api/bot/schedule` returns **503** `{ "ok": false, "reason": "unconfigured" }` until `RECALL_API_KEY` is set. Details: [`docs/BOT.md`](BOT.md).

## Examples

```bash
curl -sS "https://annotated.click/api/meetings" \
  -H "authorization: Bearer $ANNOTATED_TOKEN"

curl -sS -X POST "https://annotated.click/api/meetings/ask" \
  -H "authorization: Bearer $ANNOTATED_TOKEN" \
  -H "content-type: application/json" \
  -d '{"question":"What did we decide about the overlay?"}'

curl -sS -X POST "https://annotated.click/api/automations/run" \
  -H "authorization: Bearer $ANNOTATED_TOKEN" \
  -H "content-type: application/json" \
  -d '{"meetingId":"MEETING_ID","meeting":{"id":"MEETING_ID","title":"Q4 planning","summary":"Locked scope."}}'

curl -sS -X POST "https://annotated.click/api/bot/schedule" \
  -H "content-type: application/json" \
  -d '{"meetingUrl":"https://meet.google.com/xxx-yyyy-zzz"}'
```

Netlify proxies these paths to the `meetings`, `automations`, and `bot` Supabase functions. Deploy those functions, including the provider-check migration, before the public host will answer the new hook routes.
