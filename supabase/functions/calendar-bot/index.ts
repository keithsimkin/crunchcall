import { handleCalendarBot } from './worker.mjs'

type EdgeRuntime = {
  env: { get(name: string): string | undefined }
  serve(handler: (request: Request) => Response | Promise<Response>): void
}

const edge = (globalThis as { Deno?: EdgeRuntime }).Deno

if (!edge) {
  throw new Error('The calendar-bot function runs on the Supabase edge runtime.')
}

function read(name: string) {
  return edge.env.get(name) ?? ''
}

edge.serve((request) =>
  handleCalendarBot(request, {
    SUPABASE_URL: read('SUPABASE_URL'),
    SUPABASE_SERVICE_ROLE_KEY: read('SUPABASE_SERVICE_ROLE_KEY'),
    BOT_SCHEDULE_URL: read('BOT_SCHEDULE_URL'),
    CRUNCHCALL_GOOGLE_CLIENT_ID: read('CRUNCHCALL_GOOGLE_CLIENT_ID'),
    CRUNCHCALL_GOOGLE_CLIENT_SECRET: read('CRUNCHCALL_GOOGLE_CLIENT_SECRET'),
    GOOGLE_CLIENT_ID: read('GOOGLE_CLIENT_ID'),
    GOOGLE_CLIENT_SECRET: read('GOOGLE_CLIENT_SECRET'),
    CALENDAR_BOT_CRON_SECRET: read('CALENDAR_BOT_CRON_SECRET'),
  }),
)