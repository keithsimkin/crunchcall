# Zapier

Meeting automations can POST JSON to a Zapier Catch Hook, or Zapier can register a REST Hook that annotated stores and calls.

Public base: `https://annotated.click`

Auth for subscribe, unsubscribe, and rule writes: `Authorization: Bearer <supabase-user-access-token>`

## Payload

The `zapier` and `make` connectors send this body. `GET /api/hooks/sample?zapier=1` returns a one-element array of it for Zapier’s Perform List.

```json
{
  "event": "meeting.ready",
  "meeting": {
    "id": "mtg_sample",
    "title": "Q4 planning sync",
    "summary": "We locked scope for the launch.",
    "takeaways": ["Ship the overlay in December"],
    "actionItems": [{ "id": "a1", "text": "Send the deck", "owner": "Priya", "due": "Friday" }],
    "startedAt": 1730000000000,
    "endedAt": 1730003600000,
    "emails": []
  }
}
```

The generic `webhook` connector uses the same meeting object with `event` set to `meeting.summary` (or `action_item.created`). Catch Hook accepts either POST.

Headers:

| Header | Value |
| --- | --- |
| `Content-Type` | `application/json` |
| `X-Annotated-Event` | The `event` field |
| `X-Annotated-Source` | `zapier`, `make`, or `webhook` |
| `X-Annotated-Signature` | Present when the hook has a signing secret |

Signature format: `t=<unix seconds>,v1=<hex>`. `v1` is HMAC-SHA256 of `<unix seconds>.<raw body>` using the signing secret, lowercase hex. Compare in constant time. Reject timestamps more than five minutes off if you verify them.

Targets must be `https` on port 443. Private, loopback, and metadata hosts are rejected.

## Catch Hook

1. In Zapier, add **Webhooks by Zapier → Catch Hook** and copy the hook URL.
2. Save a rule whose action is `zapier` (or `webhook`) and whose `options.url` is that URL.

```bash
curl -sS -X POST "https://annotated.click/api/rules" \
  -H "authorization: Bearer $ANNOTATED_TOKEN" \
  -H "content-type: application/json" \
  -d '{
    "name": "Zapier catch hook",
    "rule": {
      "version": 1,
      "trigger": { "type": "meeting.ready" },
      "actions": [{
        "connector": "zapier",
        "options": {
          "url": "https://hooks.zapier.com/hooks/catch/REPLACE/ME",
          "signingSecret": "whsec_replace_me"
        }
      }]
    }
  }'
```

Fetch a sample without sending a meeting:

```bash
curl -sS "https://annotated.click/api/hooks/sample?zapier=1"
```

## REST Hook

| Step | Request |
| --- | --- |
| Subscribe | `POST /api/hooks/subscribe` with `{ "hookUrl": "<zapier target>", "event": "meeting.ready", "platform": "zapier" }` |
| Unsubscribe | `DELETE /api/hooks/subscribe/<id>` or `POST /api/hooks/unsubscribe` with `{ "id": "<id>" }` |
| Perform List | `GET /api/hooks/sample?zapier=1` |

Subscribe responds **201**:

```json
{ "ok": true, "id": "<integration id>", "event": "meeting.ready", "signingSecret": "whsec_…" }
```

annotated stores the target, creates a `meeting.ready` rule for that integration, and signs later deliveries. The same URL returns **200** and `"existing": true`. `GET /api/integrations` does not include `signingSecret`.

`POST /api/automations/run` fans a meeting out to subscribed hooks. Call it from the meeting-ready path when Zaps should fire without a manual run.
