# Make

Make scenarios use the same `meeting.ready` webhook as Zapier. Add a **Webhooks → Custom webhook** module, or register that URL with `POST /api/hooks/subscribe` and `"platform": "make"`.

Payload, signature header, and the sample URL are in [`docs/ZAPIER.md`](ZAPIER.md).

## Custom webhook scenario

1. Create a scenario and add **Webhooks → Custom webhook**. Copy the URL (`https://hook.eu1.make.com/…` or the US host).
2. Send the sample once so Make can determine the structure:

```bash
curl -sS "https://annotated.click/api/hooks/sample?zapier=1"
```

POST the first object in that array to the Make URL, or subscribe and run an automation.

3. Save a rule that posts to the URL. The `make` connector sets `X-Annotated-Source: make`.

```bash
curl -sS -X POST "https://annotated.click/api/hooks/subscribe" \
  -H "authorization: Bearer $ANNOTATED_TOKEN" \
  -H "content-type: application/json" \
  -d '{
    "targetUrl": "https://hook.eu1.make.com/REPLACE",
    "event": "meeting.ready",
    "platform": "make"
  }'
```

Or point a rule action at the URL without subscribe:

```bash
curl -sS -X POST "https://annotated.click/api/rules" \
  -H "authorization: Bearer $ANNOTATED_TOKEN" \
  -H "content-type: application/json" \
  -d '{
    "name": "Make scenario",
    "rule": {
      "version": 1,
      "trigger": { "type": "meeting.ready" },
      "actions": [{
        "connector": "make",
        "options": {
          "url": "https://hook.eu1.make.com/REPLACE",
          "signingSecret": "whsec_replace_me"
        }
      }]
    }
  }'
```

Map later modules from `meeting.title`, `meeting.summary`, `meeting.takeaways[]`, and `meeting.actionItems[]`. Filter on `event` equal to `meeting.ready` if the scenario receives other calls.

Unsubscribe with `DELETE /api/hooks/subscribe/<id>`.
