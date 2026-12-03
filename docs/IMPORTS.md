# Meeting imports (Phase 4 partial)

Cloud-side scaffolding for pulling meetings from external notetakers into a **normalized** shape before the on-cloud `meetings` schema is finalized. Local capture in annotated is unchanged.

## Supported providers

| Provider | `POST` path | Fixture |
| --- | --- | --- |
| Fathom | `/api/imports/fathom` | [`fixtures/imports/fathom.sample.json`](../fixtures/imports/fathom.sample.json) |
| Fireflies | `/api/imports/fireflies` | [`fixtures/imports/fireflies.sample.json`](../fixtures/imports/fireflies.sample.json) |
| Granola | `/api/imports/granola` | [`fixtures/imports/granola.sample.json`](../fixtures/imports/granola.sample.json) |
| Read.ai | `/api/imports/readai` | [`fixtures/imports/readai.sample.json`](../fixtures/imports/readai.sample.json) |

Send the vendor export JSON as the request body (`Content-Type: application/json`) or raw text when the export is plain text (Granola markdown-only exports — extend parser when needed).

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

Success payload includes `batchId`, `normalized`, and `utteranceCount`. Rows land in `import_batches` (see migration [`supabase/migrations/20261203120000_import_batches.sql`](../supabase/migrations/20261203120000_import_batches.sql)) so parallel work on a `meetings` table does not block imports.

`GET /api/imports` lists providers and the POST contract.

## Local tests

```bash
bun test imports/imports.test.mjs
bun test supabase/functions/imports/imports.test.mjs
```

## Roadmap

- OAuth / API keys per provider (store in Supabase secrets; never ship to the desktop app).
- Promote `import_batches` → durable meetings + utterances tables.
- Optional webhook receivers instead of manual POST uploads.