# annotated MCP

annotated exposes a **local, read-only MCP server** so other AI tools can search and read the notes already captured on this PC. No meeting bot, no cloud hop, no audio, and no API keys cross the boundary.

The app ships a demo server in [`mcp/server.ts`](../mcp/server.ts) that serves the same sample notes as the UI. It is the behavior spec for the native `crunchcalld mcp --stdio` command described in [`docs/PLAN.md`](PLAN.md).

## Run the demo

```bash
bun run mcp
```

The server speaks newline-delimited JSON-RPC over stdio and stays running until stdin closes. It writes logs to stderr only, so stdout stays clean for the MCP client.

## Connect a client

### Claude Desktop

Open **Settings → Developer → Edit Config** and add:

```json
{
  "mcpServers": {
    "annotated": {
      "command": "bun",
      "args": ["C:\\path\\to\\annotated\\mcp\\server.ts"]
    }
  }
}
```

Restart Claude Desktop. The annotated tools appear in the tools menu.

Claude Code can use the same JSON, or:

```bash
claude mcp add annotated -- bun C:\path\to\annotated\mcp\server.ts
```

### Gemini CLI

Add the same `mcpServers` object to `settings.json` in your user folder (`.gemini` on Windows and macOS), then restart Gemini CLI.

### Cursor

Add the same server to Cursor's MCP settings (`Settings → MCP → Add server`), or put this in the project's `.cursor/mcp.json`:

```json
{
  "mcpServers": {
    "annotated": {
      "command": "bun",
      "args": ["C:\\path\\to\\annotated\\mcp\\server.ts"]
    }
  }
}
```

### Muse

Muse uses the same servers as Claude and ChatGPT. In the Muse app, open **Settings → Connectors** and add:

```text
https://annotated.click/mcp-hosted/message
```

Muse Code:

```bash
muse mcp add annotated --url https://annotated.click/mcp-hosted/message --user
```

Local notes on this PC use the same stdio command as Claude (`crunchcalld mcp --stdio`). Full client steps are in [`docs/INTEGRATIONS.md`](INTEGRATIONS.md).

### Any MCP client

Use the stdio transport with:

```text
command: bun
args:    C:\path\to\annotated\mcp\server.ts
```

In the packaged app this becomes `crunchcalld mcp --stdio`, with no path to manage.

The hosted server is the same idea over HTTP. Claude, ChatGPT, Muse, Cursor, Gemini, and any other MCP client `POST` JSON-RPC to `https://annotated.click/mcp-hosted/message`. There is no per-client protocol.

## Tools

| Tool | Arguments | What it returns |
| --- | --- | --- |
| `list_meetings` | `status?`, `project?`, `query?`, `limit?` | Recent calls with people, topics, and source |
| `search_notes` | `query`, `scope?`, `limit?` | Ranked notes with the matching person, topic, action, or transcript line |
| `read_notes` | `meetingId` | Summary, takeaways, owners, dates, and the transcript |
| `read_transcript` | `meetingId` | Timestamped utterances for one call |
| `list_projects` | — | Folders on the desk and the meetings inside them |

`scope` for `search_notes` is one of `all`, `people`, `topics`, `actions`, or `projects`.

### Try asking

- “Which notes mention Maya this month?”
- “What did we promise Northwind?”
- “Summarize every open next step across Lumen.”
- “Who did I talk to about pricing?”

## Privacy

- The server is **local only** and starts with the app.
- It is **read-only**: clients cannot edit, delete, or change the folder a meeting belongs to.
- It never exposes raw audio, credentials, API keys, or the BYOK secret store.
- The app keeps a local request log so the user can see which client read what.
- Turning the server off in **Connect** ends access for every client immediately.

In the packaged product, the server will be a Rust stdio companion (see `docs/PLAN.md`) backed by SQLite + FTS5. The demo server uses the same tool names and response shapes so clients can be wired up before the native side lands.

## Hosted MCP

The **local** server above is unchanged: `bun run mcp` and `crunchcalld mcp --stdio` still read notes on this PC only. A separate **hosted** HTTP JSON-RPC server reads cloud meetings for the signed-in account (including `source=import` rows from [`docs/IMPORTS.md`](IMPORTS.md)). Any MCP client can call it; the handler does not branch on user agent or app name.

Client setup for Claude, ChatGPT, and Muse: [`docs/INTEGRATIONS.md`](INTEGRATIONS.md).

| | Local (`mcp/server.ts`) | Hosted (`supabase/functions/mcp-hosted`) |
| --- | --- | --- |
| Transport | stdio JSON-RPC | HTTP POST `/mcp-hosted/message` (+ one-shot SSE at `/mcp-hosted/sse`) |
| Data | SQLite on the PC | Cloud meetings for the bearer identity |
| Tools | `list_meetings`, `search_notes`, `read_notes`, `read_transcript`, `list_projects` | `list_meetings`, `search_meetings`, `read_meeting` |

Public URLs (Netlify proxy):

- `GET https://annotated.click/mcp-hosted` — capability card
- `POST https://annotated.click/mcp-hosted/message` — JSON-RPC (`tools/list`, `tools/call`, `initialize`)
- `POST https://annotated.click/mcp-hosted/session` — exchange a Supabase access token for an 8-hour `amcp.` bearer token
- `GET/POST https://annotated.click/mcp-hosted/oauth/authorize` — authorization-code + PKCE (S256)
- `POST https://annotated.click/mcp-hosted/oauth/token` — `authorization_code` or `urn:annotated:supabase-session`

When `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are set, tool calls without a valid bearer token do not return account data. Set `MCP_HOSTED_ALLOW_DEMO=1` to keep the built-in demo rows (or `MCP_HOSTED_DEMO_MEETINGS` JSON) for a public demo. `MCP_HOSTED_STUB=not-implemented` forces every tool call to say it is not implemented.

Tokens are HMAC-signed with `MCP_HOSTED_SIGNING_SECRET`, or with the service-role key when that secret is unset. The account page can mint a token after sign-in. OAuth metadata is also published at `/.well-known/oauth-protected-resource` and `/.well-known/oauth-authorization-server`.

```bash
curl -sS -X POST "https://annotated.click/mcp-hosted/session" \
  -H "authorization: Bearer $SUPABASE_ACCESS_TOKEN"

curl -sS -X POST "https://annotated.click/mcp-hosted/message" \
  -H "authorization: Bearer $MCP_TOKEN" \
  -H "content-type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"list_meetings","arguments":{}}}'
```

Local stdio MCP does not accept these tokens and does not call the hosted server.
