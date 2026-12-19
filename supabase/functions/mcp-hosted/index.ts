import { handleMcpHosted } from './worker.mjs'

type EdgeRuntime = {
  env: { get(name: string): string | undefined }
  serve(handler: (request: Request) => Response | Promise<Response>): void
}

const edge = (globalThis as { Deno?: EdgeRuntime }).Deno

if (!edge) {
  throw new Error('The mcp-hosted function runs on the Supabase edge runtime.')
}

function read(name: string) {
  return edge.env.get(name) ?? ''
}

edge.serve((request) =>
  handleMcpHosted(request, {
    MCP_HOSTED_DEMO_MEETINGS: read('MCP_HOSTED_DEMO_MEETINGS'),
    MCP_HOSTED_STUB: read('MCP_HOSTED_STUB'),
    SUPABASE_URL: read('SUPABASE_URL'),
    SUPABASE_SERVICE_ROLE_KEY: read('SUPABASE_SERVICE_ROLE_KEY'),
  }),
)