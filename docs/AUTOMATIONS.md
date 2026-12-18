# Automations (Phase 3)

Post-meeting rules deliver a summary and action items to Slack, Notion, Linear, HubSpot, Salesforce, Attio, Gmail, Outlook, Asana, monday.com, Zoho CRM, public webhooks, and the support and ops connectors folk, Intercom, Plain, PostHog, and Ashby. The Supabase `automations` edge function evaluates rules, calls the connectors, and writes `automation_runs`.

OAuth consent works when that provider's client id and secret are set on the function. Until those live apps exist, paste an access token in Cloud settings or `POST /api/integrations`. Tokens are encrypted before they are stored.

## Data model

| Table | Purpose |
| --- | --- |
| `integrations` | Per-user connector config and encrypted credentials |
| `automation_rules` | Named rules with a JSON `rule` document |
| `automation_runs` | Execution history, including skipped enabled rules |

`integrations.credentials_encrypted` stores `enc:v1:<iv>:<ciphertext>` (AES-GCM). The key is `AUTOMATIONS_TOKEN_KEY`, or a key derived from `SUPABASE_SERVICE_ROLE_KEY` when the dedicated key is unset. Set `AUTOMATIONS_TOKEN_KEY` in production. Legacy plaintext rows are still read. New writes from this API are ciphertext. The API never returns the token.

## Rule JSON schema

Rules live in `automation_rules.rule`. Version `1`:

```json
{
  "version": 1,
  "trigger": { "type": "meeting.ready" },
  "conditions": {
    "match": "all",
    "clauses": [
      { "field": "title", "op": "contains", "value": "Q4" }
    ]
  },
  "actions": [
    {
      "connector": "slack",
      "integrationId": "optional-uuid",
      "options": { "channel": "meetings" }
    }
  ]
}
```

- **trigger**: `meeting.ready` (alias `meeting_ready`) or `action_item.created` (alias `action_item_created`).
- **conditions** (optional): `match` is `all` (default) or `any`. Fields: `title`, `summary`, `has_action_items`, `project_id`, `tag`. Ops: `eq`, `neq`, `contains`, `not_contains`, `exists`, `not_exists`.
- **actions**: one or more of `slack`, `notion`, `linear`, `hubspot`, `webhook`, `zapier`, `make`, `salesforce`, `attio`, `gmail`, `outlook`, `asana`, `monday`, `zoho`, `folk`, `intercom`, `plain`, `posthog`, `ashby`. `integrationId` is optional; otherwise the first integration for that connector is used.

`GET /functions/v1/automations/api/rules/schema` returns the JSON Schema. `automationRuleSchema()` is in `supabase/functions/automations/rules.mjs`.

## HTTP API

Base path on Supabase: `/functions/v1/automations`. annotated.click proxies `/api/rules`, `/api/integrations`, and `/api/automations/*` to that function.

| Method | Path | Auth | Notes |
| --- | --- | --- | --- |
| GET | `/api/rules` | Bearer | List rules |
| POST | `/api/rules` | Bearer | Create rule |
| GET | `/api/rules/:id` | Bearer | Read rule |
| PATCH | `/api/rules/:id` | Bearer | Update rule |
| DELETE | `/api/rules/:id` | Bearer | Delete rule |
| GET | `/api/rules/schema` | Public | JSON Schema for rules |
| GET | `/api/integrations` | Bearer | List integrations. `hasCredentials` is boolean. No secrets. |
| POST | `/api/integrations` | Bearer | Upsert by provider. Body: `{ provider, label?, config?, token?, clearCredentials? }` |
| POST | `/api/integrations/:provider/token` | Bearer | Same upsert. Provider comes from the path. |
| DELETE | `/api/integrations/:id` | Bearer | Remove one integration |
| GET | `/api/integrations/:provider/oauth/start` | Bearer | `{ url }` for Slack, Notion, Linear, HubSpot, Salesforce, Attio, Gmail, Outlook, Asana, monday, or Zoho |
| GET | `/api/integrations/:provider/oauth/callback` | Signed `state` | Exchanges the code and stores the token. Browser page. |
| POST | `/api/automations/run` | Bearer | Evaluate enabled rules and write `automation_runs` |

Run body:

```json
{
  "meetingId": "mtg_1",
  "event": "meeting.ready",
  "meeting": {
    "id": "mtg_1",
    "title": "Q4 planning",
    "summary": "We locked scope.",
    "actionItems": [{ "id": "a1", "text": "Send deck", "owner": "Ada" }],
    "emails": ["ada@example.com"]
  },
  "actionItem": { "id": "a1", "text": "Send deck" }
}
```

`event` defaults to `meeting.ready`. `actionItem` is used by `action_item.created` and by Linear, which opens one issue for that item instead of one per action. Callers (the meetings worker, a bot-complete hook, or a manual test) POST this route. Disabled rules are omitted from the audit log. Enabled rules that do not match are stored as `skipped`.

## Connectors

Each connector posts the meeting title, summary, takeaways, and action items. Missing credentials skip the action. A ciphertext that cannot be opened fails the action.

| Connector | Required config | Delivery |
| --- | --- | --- |
| `slack` | `config.channel` or `options.channel` | `chat.postMessage` with the bot token |
| `notion` | `databaseId` (32 hex digits, dashes optional) | Creates a page in that database. Title property defaults to `Name` (`titleProperty` overrides it). |
| `linear` | `teamId` | GraphQL `issueCreate`, one issue per action item (or one for the meeting when there are none) |
| `hubspot` | token; `email` optional | Creates a CRM note. Searches a contact by `options.email`, `config.email`, or `meeting.emails` and associates it when found. |
| `salesforce` | token; `instanceUrl` for a pasted token; `email` optional | Searches Contact, then Lead, by email. Creates a Note and a completed Task on the match. Skips when nobody matches. `instanceUrl` must be an `https` Salesforce host (`*.salesforce.com`, `*.force.com`, `*.cloudforce.com`, `*.salesforce.mil`). OAuth stores `instance_url` from the token response. |
| `attio` | token; `email` optional | Finds a person by email, creates the person when missing, then writes a plaintext note. |
| `gmail` | token; `to` optional | Creates a Gmail draft (`gmail.compose`). Recipients come from `options.to`, `config.to`, or `meeting.emails`. Set `options.send` or `config.send` to send instead of drafting. |
| `outlook` | token; `to` optional | Creates an Outlook draft through Microsoft Graph. Same recipient rules as Gmail. `send: true` calls `sendMail`. |
| `asana` | `projectId` (or a URL containing the project id) | Creates one task per action item in that project. |
| `monday` | `boardId` (or a board URL); `groupId` optional | Creates one item per action item. A pasted personal API token is sent as the `Authorization` value. An OAuth token is sent as `Bearer`. |
| `zoho` | token; `apiDomain` optional; `email` optional | Searches Contacts by email and creates a note. `apiDomain` must be an `https` `zohoapis` host. Defaults to `https://www.zohoapis.com`. OAuth stores `api_domain` when Zoho returns one. |
| `folk` | API key; `email` optional | Looks up a person with `GET /v1/people?filter[emails][eq]=` and creates a public note on that person. Skips when nobody matches. |
| `intercom` | access token; `email` optional; `region` `us` (default), `eu`, or `au` | Searches a contact by email. Adds an admin note on an open conversation when one exists, otherwise a contact note. Skips when no contact matches. |
| `plain` | API key; `email` optional | Upserts the customer by email, then `createThread` with the summary as the first message. |
| `posthog` | project API key; `host` optional; `distinctId` optional | `POST {host}/i/v0/e/` with event `meeting_ready` and summary properties. Blank host uses `https://us.i.posthog.com`. `us.posthog.com` and `app.posthog.com` map there; `eu.posthog.com` maps to `https://eu.i.posthog.com`. Other hosts use the same public-https checks as webhooks, including DNS when the worker can resolve it. |
| `ashby` | API key; `email` optional | `candidate.search` by email, then `candidate.createNote`. Skips when nothing matches. A match that has `applicationIds` is still a candidate note, which is how Ashby attaches notes to that application. |
| `webhook` | `config.webhookUrl`, `options.url`, or an encrypted URL | `POST` JSON `{ event, meeting, actionItem? }`. `event` is `meeting.summary` or `action_item.created`. |
| `zapier` | same URL fields | Same meeting object with `event: "meeting.ready"`. See [`docs/ZAPIER.md`](ZAPIER.md). |
| `make` | same URL fields | Same `meeting.ready` JSON as Zapier. See [`docs/MAKE.md`](MAKE.md). |

When `options.signingSecret`, `config.signingSecret`, or a `signingSecret` field inside the encrypted credential JSON is set, the POST includes `X-Annotated-Signature: t=<unix seconds>,v1=<hex>`. `v1` is HMAC-SHA256 of `<unix seconds>.<raw body>`. `GET /api/integrations` omits `signingSecret`. `POST /api/hooks/subscribe` creates a `zapier` or `make` row plus a matching rule and returns the secret once. Sample: `GET /api/hooks/sample`.

Webhook targets must be `https` on port 443, with no userinfo. Literal private, loopback, link-local, and metadata addresses are rejected, including `169.254.169.254`, `localhost`, and `*.internal`. When the worker resolves DNS, a name that points at a private address is rejected too. Redirects are not followed. The check does not pin the TCP connection to the resolved address.

## OAuth and admin tokens

Register this redirect URL on each app, with `AUTOMATIONS_PUBLIC_URL` as the origin (default `https://annotated.click`):

| Provider | Redirect | Scopes |
| --- | --- | --- |
| Slack | `/api/integrations/slack/oauth/callback` | Bot `chat:write` |
| Notion | `/api/integrations/notion/oauth/callback` | Public integration, user owner |
| Linear | `/api/integrations/linear/oauth/callback` | `write` |
| HubSpot | `/api/integrations/hubspot/oauth/callback` | `crm.objects.contacts.read`, `crm.objects.notes.write` |
| Salesforce | `/api/integrations/salesforce/oauth/callback` | `api`, `refresh_token`. Login host defaults to `https://login.salesforce.com`. `SALESFORCE_LOGIN_URL` may be `https://login.salesforce.com` or `https://test.salesforce.com`. |
| Attio | `/api/integrations/attio/oauth/callback` | `note:read-write`, `record_permission:read-write`, `object_configuration:read` |
| Gmail | `/api/integrations/gmail/oauth/callback` | `https://www.googleapis.com/auth/gmail.compose` |
| Outlook | `/api/integrations/outlook/oauth/callback` | `offline_access`, `https://graph.microsoft.com/Mail.ReadWrite` |
| Asana | `/api/integrations/asana/oauth/callback` | `tasks:write` |
| monday | `/api/integrations/monday/oauth/callback` | `boards:write` |
| Zoho CRM | `/api/integrations/zoho/oauth/callback` | `ZohoCRM.modules.contacts.READ`, `ZohoCRM.modules.notes.CREATE`. Accounts host defaults to `https://accounts.zoho.com`. `ZOHO_ACCOUNTS_URL` may be another `https://accounts.zoho.*` host from the allowlist (`eu`, `in`, `com.au`, `jp`, `ca`, `sa`). |

Function env:

- `AUTOMATIONS_TOKEN_KEY` — required in production
- `AUTOMATIONS_PUBLIC_URL` — origin used in redirect URIs
- `SLACK_CLIENT_ID`, `SLACK_CLIENT_SECRET`
- `NOTION_CLIENT_ID`, `NOTION_CLIENT_SECRET`
- `LINEAR_CLIENT_ID`, `LINEAR_CLIENT_SECRET`
- `HUBSPOT_CLIENT_ID`, `HUBSPOT_CLIENT_SECRET`
- `SALESFORCE_CLIENT_ID`, `SALESFORCE_CLIENT_SECRET`, optional `SALESFORCE_LOGIN_URL`
- `ATTIO_CLIENT_ID`, `ATTIO_CLIENT_SECRET`
- `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET`
- `OUTLOOK_CLIENT_ID`, `OUTLOOK_CLIENT_SECRET`
- `ASANA_CLIENT_ID`, `ASANA_CLIENT_SECRET`
- `MONDAY_CLIENT_ID`, `MONDAY_CLIENT_SECRET`
- `ZOHO_CLIENT_ID`, `ZOHO_CLIENT_SECRET`, optional `ZOHO_ACCOUNTS_URL`

`GET /api/integrations/:provider/oauth/start` returns `oauth_not_configured` (HTTP 501) until that pair is set. Paste a token instead:

```json
POST /api/integrations/slack/token
{ "token": "xoxb-…", "config": { "channel": "meetings" } }
```

The same body works on `POST /api/integrations` with `"provider": "slack"`. Notion internal integration tokens, Linear personal keys, HubSpot private-app tokens, Salesforce access tokens, Attio access tokens, Gmail and Outlook access tokens, Asana personal access tokens, monday personal API tokens, and Zoho access tokens use the same path. A Salesforce paste also needs `config.instanceUrl`. A Zoho paste can set `config.apiDomain`. A webhook URL can be `config.webhookUrl` or the `token` field (it is encrypted and still SSRF-checked). Salesforce instance URLs and Zoho API domains are checked the same way: `https` only, no userinfo, port 443, and a host on that provider's allowlist. Private and metadata addresses are rejected.

folk, Intercom, Plain, PostHog, and Ashby are API-key connectors. Paste the key as `token` on `POST /api/integrations` (or `POST /api/integrations/:provider/token`). They do not use OAuth.

```json
POST /api/integrations/folk/token
{ "token": "folk_…", "config": { "email": "ada@example.com", "logFolk": true } }
```

PostHog `config.host` is SSRF-checked the same way as a webhook URL and stored as an origin. Intercom `config.region` is `us`, `eu`, or `au`.

The desktop Cloud settings section edits one rule named "Post meeting notes": enable switch, trigger, Slack channel, Notion database, webhook URL, Linear team, HubSpot logging, the CRM and work destinations (Salesforce, Attio, Gmail draft, Outlook draft, Asana project, monday board, Zoho note), and the support and ops switches. Connect opens the OAuth URL for the OAuth connectors. Token and API-key fields call the admin token path. Gmail and Outlook save drafts. Set `"send": true` on the action options, or on the integration config, to send the email instead.

## Security notes

- Rule and integration CRUD use the caller's Supabase Auth bearer token. RLS keeps rows on `auth.uid()`.
- Run inserts and the OAuth callback use the service role. The callback trusts the HMAC `state` (10 minute expiry), not a browser bearer token.
- Webhook URLs in `config` are visible to the owning user. Tokens are not.
- Outbound webhook rate limiting is still a platform concern; this function rejects private targets and redirects.

## Tests

```bash
bun test supabase/functions/automations/automations.test.mjs src/features/automations/draft.test.ts
```

Connector HTTP is mocked. The suite covers condition matching, both triggers, audited runs, encrypted token storage, Slack and Gmail OAuth, Salesforce instance checks, webhook SSRF, and the folk, Intercom, Plain, PostHog, and Ashby deliveries.

## Related docs

Phase 3 scope is in `docs/CIRCLEBACK_PARITY.md`.
