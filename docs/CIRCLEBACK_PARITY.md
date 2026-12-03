# Meeting sync payload (Circleback parity)

Desktop clients POST finished meetings to `POST /api/meetings/sync/upload` with a Supabase user JWT (`Authorization: Bearer …`). The body is one JSON object with three top-level keys.

## `meeting`

| Field       | Type              | Notes                              |
|-------------|-------------------|------------------------------------|
| `id`        | string            | Local desk id (stable on this PC)  |
| `title`     | string            |                                    |
| `startedAt` | number \| null    | Unix ms                            |
| `endedAt`   | number \| null    | Unix ms                            |
| `status`    | string            | `live`, `processing`, `ready`, `draft` |
| `createdAt` | number            | Unix ms                            |
| `updatedAt` | number            | Unix ms                            |

## `notes`

`null` when the meeting has no note row yet. Otherwise:

| Field        | Type       |
|--------------|------------|
| `summary`    | string     |
| `takeaways`  | string[]   |
| `markdown`   | string     |
| `updatedAt`  | number     |

## `utterances`

Ordered array (by `seq`):

| Field       | Type              |
|-------------|-------------------|
| `id`        | string            |
| `speaker`   | string \| null    |
| `text`      | string            |
| `startedAt` | number \| null    |
| `endedAt`   | number \| null    |
| `seq`       | number            |

`actionItems` may be added in a later phase; Phase 0 upload sends meeting, notes, and utterances only.