import { handleBot } from './worker.mjs'

type EdgeRuntime = {
  env: { get(name: string): string | undefined }
  serve(handler: (request: Request) => Response | Promise<Response>): void
}

const edge = (globalThis as { Deno?: EdgeRuntime }).Deno

if (!edge) {
  throw new Error('The bot function runs on the Supabase edge runtime.')
}

function read(name: string) {
  return edge.env.get(name) ?? ''
}

edge.serve((request) =>
  handleBot(request, {
    SUPABASE_URL: read('SUPABASE_URL'),
    SUPABASE_SERVICE_ROLE_KEY: read('SUPABASE_SERVICE_ROLE_KEY'),
    RECALL_API_KEY: read('RECALL_API_KEY'),
    RECALL_API_BASE: read('RECALL_API_BASE'),
    RECALL_WEBHOOK_SECRET: read('RECALL_WEBHOOK_SECRET'),
  }),
)