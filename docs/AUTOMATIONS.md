# Automations (Phase 3 foundation)

Post-meeting automation rules and outbound connectors live behind the Supabase `automations` edge function. This slice is intentionally stubbed: connectors no-op or log unless credentials (or a webhook URL) are present. OAuth consent UIs for Slack, Notion, Linear, and HubSpot are **not** built yet.

## Data model

| Table | Purpose |
| --- | --- |
| `integrations` | Per-user connector configuration and `credentials_encrypted` placeholder |
| `automation_rules` | Named rules with a JSON `rule` document |
| `automation_runs` | Execution history (written by the edge worker with the service role) |

`integrations.credentials_encrypted` is plain text today. **Do not ship production OAuth tokens** until application-level encryption or a vault/KMS integration is in place.

## Rule JSON schema

Rules are stored in `automation_rules.rule`. Version `1` shape:

```json
{
  "version": 1,
  "trigger": { "type": "meeting_ready" },
  "conditions": {
    "match": "all",
    "clauses": [
      { "field": "title", "op": "contains", "value": "Q4" }
    ]
  },
  "actions": [
    {
      "connector": "webhook",
      "integrationId": "optional-uuid",
      "options": { "url": "https://example.com/hook" }
    }
  ]
}
```

- **trigger**: only `meeting_ready` for now.
- **conditions** (optional): `match` is `all` (default) or `any`. Clauses support fields `title`, `summary`, `has_action_items`, `project_id`, `tag` with ops `eq`, `neq`, `contains`, `not_contains`, `exists`, `not_exists`.
- **actions**: one or more outbound steps. `integrationId` is optional; otherwise the first integration for that `connector` is used.

Fetch the canonical schema from the API:

`GET /functions/v1/automations/api/rules/schema` (Bearer token required)

Programmatic export: `automationRuleSchema()` in [`supabase/functions/automations/rules.mjs`](/C:/Users/CORE%20i5/.t3/worktrees/meatola/t3-code-8055c7ad-a6454af57ae48d95/supabase/functions/automations/rules.mjs).

## HTTP API

Base path on Supabase: `/functions/v1/automations`

| Method | Path | Auth | Notes |
| --- | --- | --- | --- |
| GET | `/api/rules` | Bearer | List rules |
| POST | `/api/rules` | Bearer | Create rule |
| GET | `/api/rules/:id` | Bearer | Read rule |
| PATCH | `/api/rules/:id` | Bearer | Update rule |
| DELETE | `/api/rules/:id` | Bearer | Delete rule |
| GET | `/api/rules/schema` | Bearer | JSON Schema for rules |
| POST | `/api/automations/run` | Bearer | Body: `{ "meetingId": "...", "meeting": { ... } }` |

`POST /api/automations/run` loads the caller's enabled rules, evaluates conditions against the meeting payload (or a minimal stub when only `meetingId` is sent), runs connector stubs, and records `automation_runs`.

## Connectors

| Connector | Behavior without credentials | With configuration |
| --- | --- | --- |
| `slack` | Skip (log) | Stub log only — **TODO OAuth** |
| `notion` | Skip (log) | Stub log only — **TODO OAuth** |
| `linear` | Skip (log) | Stub log only — **TODO OAuth** |
| `hubspot` | Skip (log) | Stub log only — **TODO OAuth** |
| `webhook` | Skip if no URL | `POST` JSON `{ event, meeting }` to `integrations.config.webhookUrl` or `actions[].options.url` |

Modules: [`supabase/functions/automations/connectors/`](/C:/Users/CORE%20i5/.t3/worktrees/meatola/t3-code-8055c7ad-a6454af57ae48d95/supabase/functions/automations/connectors/).

## Security notes

- All rule CRUD requires a valid Supabase Auth bearer token; RLS scopes rows to `auth.uid()`.
- Run history inserts use the service role inside the edge function so clients cannot forge other users' runs.
- Treat webhook URLs as secrets when they embed tokens; prefer storing them in `credentials_encrypted` once encryption exists.
- Rate-limit and validate outbound webhook targets before production (SSRF hardening TODO).

## Tests

```bash
bun test supabase/functions/automations/automations.test.mjs
```

Covers condition matching and webhook delivery with a mocked `fetch`.

## Related docs

`docs/CIRCLEBACK_PARITY.md` is not in this repository yet; Phase 3 automation scope here follows the orchestrated implementation brief (Circleback-style post-meeting pushes).