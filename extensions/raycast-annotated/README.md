# annotated for Raycast

Three commands against the hosted API:

| Command | Call |
| --- | --- |
| Search Meetings | `GET /api/meetings` |
| Copy Last Summary | Newest meeting, then `GET /api/meetings/:id`, copy `notes.summary` |
| Ask annotated | `POST /api/meetings/ask` |

Set **API base URL** to `https://annotated.click` and **Access token** to the same Supabase user access token as `ANNOTATED_TOKEN`.

Notes that never leave this PC are not in that API. Use the local MCP server for those (`bun run mcp`, [`docs/MCP.md`](../../docs/MCP.md)). This extension does not spawn that server.

```bash
cd extensions/raycast-annotated
npm install
npx ray develop
```

Replace `icon.png` before publishing the extension. The file in the repo is a placeholder.
