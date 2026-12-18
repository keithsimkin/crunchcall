# annotated CLI

`scripts/annotated-cli.mjs` calls the public API with a Supabase user access token.

```bash
export ANNOTATED_TOKEN="your-access-token"
export ANNOTATED_API_BASE="https://annotated.click"   # optional

bun run annotated meetings list
bun run annotated ask "What did we decide about the overlay?"
```

`meetings list` prints `title`, `status`, and `id`, tab-separated. Add `--json` for the raw array.

`ask` posts to `POST /api/meetings/ask` and prints the `text` field. That route searches cloud meetings and cites them. It uses the hosted writer when the function has a key, and an extractive answer otherwise. See [`docs/MEETINGS_API.md`](MEETINGS_API.md).

`ANNOTATED_WORKSPACE_ID` limits both commands to one workspace.

The token is the same bearer token as the meetings API. Do not commit it.

See [`docs/PUBLIC_API.md`](PUBLIC_API.md).
