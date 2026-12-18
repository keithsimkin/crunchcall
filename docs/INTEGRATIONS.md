# AI client integrations

Claude, ChatGPT, Muse, and any other MCP client talk to the same annotated servers. Nothing in the protocol is client-specific.

| | What you connect | Address |
| --- | --- | --- |
| Local notes on this PC | stdio MCP | `crunchcalld mcp --stdio` (demo: `bun run mcp`) |
| Hosted library | HTTP JSON-RPC | `https://annotated.click/mcp-hosted/message` |

`GET https://annotated.click/mcp-hosted` returns the capability card (transport, tool names). Tool calls are `POST` JSON-RPC to the message URL: `initialize`, `tools/list`, `tools/call`, and `ping`. A one-shot SSE hint lives at `https://annotated.click/mcp-hosted/sse`.

Hosted tools today are `list_meetings`, `search_meetings`, and `read_meeting`. They read the hosted demo library (or `MCP_HOSTED_DEMO_MEETINGS` on the edge function). Account-scoped meetings still need the OAuth path; do not treat this URL as private data until that ships. Local stdio stays read-only against notes on this PC. See [`docs/MCP.md`](MCP.md).

## Claude

**Hosted.** In Claude, open **Settings → Connectors → Add custom connector** and paste:

```text
https://annotated.click/mcp-hosted/message
```

Claude Code:

```bash
claude mcp add --transport http annotated https://annotated.click/mcp-hosted/message
```

**Local.** **Settings → Developer → Edit Config**:

```json
{
  "mcpServers": {
    "annotated": {
      "command": "crunchcalld",
      "args": ["mcp", "--stdio"]
    }
  }
}
```

## ChatGPT

**Hosted.** In ChatGPT, open **Settings → Connectors** (or Apps) and add a custom MCP server with the same URL:

```text
https://annotated.click/mcp-hosted/message
```

**Local (desktop).** Add an MCP server named `annotated`, command `crunchcalld`, arguments `mcp --stdio`.

## Muse

Muse uses the same hosted URL. In the Muse app, open **Settings → Connectors** and add a custom connector:

```text
https://annotated.click/mcp-hosted/message
```

Muse Code can register it directly:

```bash
muse mcp add annotated --url https://annotated.click/mcp-hosted/message --user
```

Or merge this into `~/.config/muse/settings.json` (`$XDG_CONFIG_HOME/muse/settings.json` when that variable is set):

```json
{
  "schema_version": 1,
  "mcpServers": {
    "annotated": {
      "type": "streamable-http",
      "url": "https://annotated.click/mcp-hosted/message"
    }
  }
}
```

Local notes on this PC use the same `crunchcalld mcp --stdio` entry as Claude.

## Any other MCP client

Point a remote MCP client at `https://annotated.click/mcp-hosted/message`, or a stdio client at `crunchcalld mcp --stdio`. Cursor, Gemini CLI, and other clients use those same two addresses. Setup snippets for the local server are in [`docs/MCP.md`](MCP.md).
