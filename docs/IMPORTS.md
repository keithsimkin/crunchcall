# Meeting imports

Pull Fathom, Fireflies, Granola, and Read.ai exports into cloud meetings with `source` set to `import`. Local capture in annotated is unchanged.

## Supported providers

| Provider | `POST` path | Fixture |
| --- | --- | --- |
| Fathom | `/api/imports/fathom` | [`fixtures/imports/fathom.sample.json`](../fixtures/imports/fathom.sample.json) |
| Fireflies | `/api/imports/fireflies` | [`fixtures/imports/fireflies.sample.json`](../fixtures/imports/fireflies.sample.json) |
| Granola | `/api/imports/granola` | [`fixtures/imports/granola.sample.json`](../fixtures/imports/granola.sample.json) |
| Read.ai | `/api/imports/readai` | [`fixtures/imports/readai.sample.json`](../fixtures/imports/readai.sample.json) |

Send the vendor export as:

- `Content-Type: application/json` — one meeting, a JSON array, or a wrapper such as `{ "meetings": [...] }` / `{ "transcripts": [...] }`
- `Content-Type: application/zip` — a ZIP of `.json` meetings and optional `.md` / `.txt` notes (store or deflate)
- `text/plain` — Granola markdown, or notes-only text for the other three providers
- `multipart/form-data` — a file field named `file`

Best-effort field names cover the common export and API shapes (Fathom `recording_id` / `speaker.display_name`, Fireflies `sentences` or `transcript`, Granola `notes_markdown`, Read.ai `meeting.segments` or `sessionId`). Re-importing the same external id updates that meeting.

## Normalized shape

Shared types live in [`imports/types.mjs`](../imports/types.mjs) (and [`imports/types.ts`](../imports/types.ts)). Each parser returns:

- `meeting` metadata: `externalId`, `title`, `startedAt`, `endedAt`, `participants`, `sourceUrl`
- `utterances[]`: speaker, text, optional `startMs` / `endMs`
- `notes`: `summary`, `takeaways`, `actionItems`, optional `rawMarkdown`

[`imports/normalize.mjs`](../imports/normalize.mjs) trims and validates this shape.

## API

**Edge function:** `supabase/functions/imports`  
**Public path (via Netlify):** `POST https://annotated.click/api/imports/:provider`

Example:

```bash
curl -sS -X POST "https://annotated.click/api/imports/fathom" \
  -H "content-type: application/json" \
  --data-binary @fixtures/imports/fathom.sample.json
```

With `Authorization: Bearer <supabase access token>`, each meeting is upserted into the caller’s workspace with **`source` = `import`** (`client_id` `import:<provider>:<externalId>`), plus notes, utterances, and action items. The response includes `applied`, `source`, and a `meetings` list (`batchId`, `status`, `meetingId`).

Without a token the payload is still parsed and staged. Rows land in `import_batches` (migrations [`supabase/migrations/20261203184000_import_batches.sql`](../supabase/migrations/20261203184000_import_batches.sql) and [`supabase/migrations/20261218123000_import_apply.sql`](../supabase/migrations/20261218123000_import_apply.sql)). The table is service-role only.

`GET /api/imports` lists providers, formats, and the POST contract.

`GET /api/imports/batches` (signed in) returns recent batch status for that account: title, provider, utterance count, `staged` / `applied` / `failed`, and `meetingId` when the cloud meeting was written.

The account page (`/account`) and **Settings → Cloud** in the desktop app upload a file or pasted JSON and show that batch list.

## Local tests

```bash
bun run imports:test
```

## Roadmap

- OAuth / API keys per provider (store in Supabase secrets; never ship to the desktop app).
- Optional webhook receivers instead of manual uploads.