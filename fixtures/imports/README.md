# Meeting import fixtures

Tiny sample exports used by `imports/` parsers and `bun test supabase/functions/imports/imports.test.mjs`. Each file is the **minimal** JSON shape the corresponding provider parser accepts today.

| Provider | File | Expected top-level fields |
| --- | --- | --- |
| Fathom | `fathom.sample.json` | `recording_id`, `title`, `created_at`, `transcript[]` (`speaker_name`, `text`, `timestamp`) |
| Fireflies | `fireflies.sample.json` | `id`, `title`, `date`, `sentences[]` (`speaker_name`, `text`, `start_time`) |
| Granola | `granola.sample.json` | `id`, `title`, `created_at`, `lines[]` (`speaker`, `text`, `offset_ms`), optional `notes_markdown` |
| Read.ai | `readai.sample.json` | `meeting.meetingId`, `meeting.name`, `meeting.startTime`, `meeting.segments[]` |

POST the raw JSON body, a ZIP of those JSON files, or markdown notes to `POST /api/imports/:provider` (see [`docs/IMPORTS.md`](../../docs/IMPORTS.md)). With an account bearer token the edge function writes `source=import` meetings and records batch status.

Vendor export UIs change often — extend the parser when a field name drifts; keep these fixtures updated as the canonical minimal contract.