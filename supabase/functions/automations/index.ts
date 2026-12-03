import { handleAutomations } from './worker.mjs'

type EdgeRuntime = {
  env: { get(name: string): string | undefined }
  serve(handler: (request: Request) => Response | Promise<Response>): void
}

const edge = (globalThis as { Deno?: EdgeRuntime }).Deno

if (!edge) {
  throw new Error('The automations function runs on the Supabase edge runtime.')
}

function read(name: string) {
  return edge.env.get(name) ?? ''
}

edge.serve((request) =>
  handleAutomations(request, {
    SUPABASE_URL: read('SUPABASE_URL'),
    SUPABASE_SERVICE_ROLE_KEY: read('SUPABASE_SERVICE_ROLE_KEY'),
  }),
)