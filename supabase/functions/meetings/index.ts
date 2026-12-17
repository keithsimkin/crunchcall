import { handleMeetings } from './worker.mjs'

type EdgeRuntime = {
  env: { get(name: string): string | undefined }
  serve(handler: (request: Request) => Response | Promise<Response>): void
}

const edge = (globalThis as { Deno?: EdgeRuntime }).Deno

if (!edge) {
  throw new Error('The meetings function runs on the Supabase edge runtime.')
}

function read(name: string) {
  return edge.env.get(name) ?? ''
}

edge.serve((request) =>
  handleMeetings(request, {
    SUPABASE_URL: read('SUPABASE_URL'),
    SUPABASE_SERVICE_ROLE_KEY: read('SUPABASE_SERVICE_ROLE_KEY'),
    ANNOTATED_WRITER_API_KEY: read('ANNOTATED_WRITER_API_KEY'),
    ANNOTATED_WRITER_BASE_URL: read('ANNOTATED_WRITER_BASE_URL'),
    ANNOTATED_WRITER_MODEL: read('ANNOTATED_WRITER_MODEL'),
    WRITER_API_KEY: read('WRITER_API_KEY'),
    WRITER_BASE_URL: read('WRITER_BASE_URL'),
    WRITER_MODEL: read('WRITER_MODEL'),
  }),
)