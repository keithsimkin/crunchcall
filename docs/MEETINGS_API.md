# Cloud meetings API (phase 0–1)

Postgres schema and a `meetings` Supabase Edge Function for syncing desktop meeting data to the cloud. No Recall bots, automations, or desktop UI in this phase.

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

Netlify (`netlify.toml`) proxies `/api/meetings` and `/api/meetings/*` to `.../functions/v1/meetings/api/meetings`.

All routes require `Authorization: Bearer <supabase-user-jwt>`.

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/api/meetings?workspaceId=` | List meetings (newest first). Omit `workspaceId` to use the personal workspace (created on first call). |
| `POST` | `/api/meetings` | Create a meeting (`workspaceId`, `title`, `status`, optional `clientId`, metadata). |
| `GET` | `/api/meetings/:id` | Meeting plus `notes`, `utterances`, `actionItems`. `:id` is the cloud UUID. |
| `DELETE` | `/api/meetings/:id` | Delete the cloud meeting. Child notes, utterances, action items, and recordings cascade. |
| `POST` | `/api/meetings/sync/upload` | Upsert by desktop `meeting.id` / `clientId`. Notes are last-write-wins; utterances are append-only. |
| `POST` | `/api/meetings/sync/delete` | Delete by desktop `clientId`. Missing rows return `{ "ok": true, "deleted": false }`. |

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

Response: `{ "ok": true, "meetingId": "<uuid>", "clientId": "..." }`.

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
- Local SQLite shapes: `native/crates/crunchcall-db/src/lib.rs`

`docs/CIRCLEBACK_PARITY.md` was referenced in planning but is not in the repo yet; this schema mirrors the desktop DB entities plus workspace/calendar/bot stubs for later Circleback-style parity.