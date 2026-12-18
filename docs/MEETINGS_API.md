# Cloud meetings API (phase 0–1)

Postgres schema and a `meetings` Supabase Edge Function for syncing desktop meetings, generating notes when a meeting is ready, and answering Ask over that library.

Recall bots, automations, and a public share token are separate tracks. The web viewer at `/meetings/:id` is signed-in and read-only.

## Schema overview

| Table | Purpose |
| --- | --- |
| `profiles` | One row per `auth.users` id (`display_name`, timestamps). |
| `workspaces` | Named container; `personal` marks the auto-created private workspace. |
| `workspace_members` | `(workspace_id, user_id, role)` with `owner` / `admin` / `member`. |
| `meetings` | Cloud row per call; `client_id` is the desktop SQLite id for idempotent sync. |
| `utterances` | Transcript lines (`speaker`, `you`, `at_label`, `text`, `seq`). |
| `notes` | One row per meeting (`summary`, `takeaways` jsonb, `markdown`, `ask_json`). |
| `action_items` | Extracted next steps (`owner`, `due`, `position`). |
| `recordings` | Stub for future media (`storage_path`, `status`). |
| `calendar_connections` | Per-user calendar link metadata inside a workspace (no OAuth secrets yet). |
| `bot_join_policies` | Stub per workspace (`enabled`, `rules` jsonb). |

RLS: authenticated users read and write rows only in workspaces where they appear in `workspace_members`. The edge function uses the **service role** and validates the caller JWT itself (same pattern as `billing`).

Helper SQL: `is_workspace_member(uuid)`, `meeting_workspace_id(uuid)`.

## HTTP routes

Base URL after deploy:

`https://<project-ref>.supabase.co/functions/v1/meetings`

Netlify (`netlify.toml`) proxies `/api/meetings` and `/api/meetings/*` to `.../functions/v1/meetings/api/meetings`, and rewrites `/meetings/*` to the site shell for the viewer.

All routes require `Authorization: Bearer <supabase-user-jwt>`.

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/api/meetings?workspaceId=` | List meetings (newest first). Omit `workspaceId` to use the personal workspace (created on first call). |
| `POST` | `/api/meetings` | Create a meeting (`workspaceId`, `title`, `status`, optional `clientId`, metadata). |
| `GET` | `/api/meetings/:id` | Meeting plus `notes`, `utterances`, `actionItems`. `:id` is the cloud UUID. |
| `DELETE` | `/api/meetings/:id` | Delete the cloud meeting. Child notes, utterances, action items, and recordings cascade. |
| `POST` | `/api/meetings/sync/upload` | Upsert by desktop `meeting.id` / `clientId`. Notes are last-write-wins; utterances are append-only. A `ready` meeting with no summary is noted automatically. |
| `POST` | `/api/meetings/sync/delete` | Delete by desktop `clientId`. Missing rows return `{ "ok": true, "deleted": false }`. |
| `POST` | `/api/meetings/:id/generate` | Rewrite summary, takeaways, and action items from the stored transcript. Meeting must be `ready`. |
| `POST` | `/api/meetings/ask` | Answer a question over Postgres full-text search. Citations point at meetings and utterances. |

### Sync upload body

```json
{
  "workspaceId": "uuid",
  "meeting": {
    "id": "desktop-sqlite-id",
    "title": "Product sync",
    "status": "ready",
    "startedAt": 1730000000000,
    "endedAt": 1730002400000,
    "people": ["Priya"],
    "topics": ["Overlay"]
  },
  "notes": {
    "summary": "...",
    "takeaways": ["..."],
    "markdown": "# Notes"
  },
  "utterances": [
    { "id": "u1", "speaker": "Priya", "you": false, "at": "9:01", "text": "..." }
  ],
  "actions": [
    { "id": "a1", "text": "Follow up", "owner": "Jon", "due": "Friday" }
  ]
}
```

Response: `{ "ok": true, "meetingId": "<uuid>", "clientId": "...", "notesGenerated": false }`.

`notesGenerated` is true when this upload ran the note pipeline. `writer` is `extractive`, `byok`, or `hosted`. Send `"generateNotes": true` to replace a summary that was already uploaded.

Notes are generated when `meeting.status` is `ready` and `notes.summary` is missing or blank. A desktop upload that already includes a summary is kept. Bot or import code that only stores a transcript should set `status` to `ready` (or `POST /api/meetings/:id/generate` after that).

### Generate

`POST /api/meetings/<uuid>/generate`

Optional body: `{ "apiKey": "<byok key, not stored>" }`.

`409` when the meeting is not `ready`. `422` when it has no transcript lines. `403` when the caller is not in the meeting's workspace.

### Ask

`POST /api/meetings/ask`

```json
{
  "question": "What did Priya say about the overlay?",
  "workspaceId": "optional-uuid",
  "meetingId": "optional cloud uuid or desktop client id",
  "apiKey": "optional, not stored"
}
```

Omit `workspaceId` to search every workspace the caller belongs to. `meetingId` limits citations to one meeting.

```json
{
  "ok": true,
  "text": "Priya said to ship the overlay on Friday.",
  "source": "writer",
  "mode": "hosted",
  "model": "gpt-4.1-mini",
  "citations": [
    {
      "meetingId": "<uuid>",
      "clientId": "desktop-1",
      "title": "Product sync",
      "utteranceId": "<uuid>",
      "speaker": "Priya",
      "at": "9:01",
      "text": "We decided to ship the overlay on Friday.",
      "kind": "utterance"
    }
  ]
}
```

`source` is `writer` or `extractive`. `kind` is `utterance`, `notes`, or `meeting`. With no writer key, the reply lists the matching lines and does not call a model.

Search is `public.search_meeting_corpus` (service role only) over generated `tsvector` columns on utterances (speaker + text), notes (summary + markdown), and meeting title/preview.

## Model and keys

The note pipeline and Ask share one OpenAI-compatible chat completions client. The system prompt for notes is the same string the desktop sends to `writer.complete` (`NOTES_WRITER_SYSTEM`). Ask starts from the desktop Ask system prompt and adds a line that every fact must name the meeting.

Resolution order:

| Priority | Source | `mode` | Stored? |
| --- | --- | --- | --- |
| 1 | Request body `apiKey` | `byok` | No. Sent only on that call. |
| 2 | Edge secret `WRITER_API_KEY` | `byok` | Org key in Supabase secrets. |
| 3 | Edge secret `ANNOTATED_WRITER_API_KEY` | `hosted` | Annotated-hosted key. |
| 4 | None of the above | `extractive` | No model call. Keyword summary / cited lines. |

Optional:

| Secret | Use |
| --- | --- |
| `ANNOTATED_WRITER_BASE_URL` | Hosted base URL. Default `https://api.openai.com/v1`. |
| `ANNOTATED_WRITER_MODEL` | Hosted model. Default `gpt-4.1-mini`. |
| `WRITER_BASE_URL` | BYOK base URL. Falls back to the hosted base, then OpenAI. |
| `WRITER_MODEL` | BYOK model. Falls back to the hosted model, then `gpt-4.1-mini`. |

The key is sent as `Authorization: Bearer` to `{baseUrl}/chat/completions`. It is not written to Postgres, logs, or the JSON response.

Desktop Ask does not copy the on-device writer key into this request. Signed-in cloud Ask uses the hosted or org key above. A caller that wants per-user BYOK can pass `apiKey` itself.

## Web viewer

`https://annotated.click/meetings/<cloud uuid>` is a read-only page for a signed-in workspace member (`SiteShell`). It loads `GET /api/meetings/:id`.

Public share links (a token that works while signed out) are not in this phase. Add a share-token column and an unauthenticated read before sending those links.

### Conflict policy

`notes.updatedAt` is milliseconds. The stored note is replaced only when the incoming timestamp is greater than or equal to `notes.updated_at`. Action items are replaced in the same case so they stay with the winning note.

Utterances are never deleted by upload. A line is inserted when its `id` is not already stored as `utterances.client_id`.

The schema has no retention-days column. Delete-everywhere is the cascade delete above. See [DESKTOP_SYNC.md](./DESKTOP_SYNC.md).

## Deploy

```bash
supabase link --project-ref nnanwekmhkxcwxrbhtld
supabase db push
supabase functions deploy meetings
```

`SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are injected. `verify_jwt` is **false** on the function; routes validate the user JWT in code (like `billing` account routes).

## Tests

```bash
bun test supabase/functions/meetings/meetings.test.mjs
```

## Related docs

- [`docs/BILLING.md`](./BILLING.md) — edge function auth pattern
- [`docs/DESKTOP_SYNC.md`](./DESKTOP_SYNC.md) — when the desktop calls cloud Ask
- Local SQLite shapes: `native/crates/crunchcall-db/src/lib.rs`
