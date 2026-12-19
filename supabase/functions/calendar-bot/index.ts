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
    GOOGLE_CALENDAR_CLIENT_ID: read('GOOGLE_CALENDAR_CLIENT_ID') || read('GOOGLE_CLIENT_ID'),
    GOOGLE_CALENDAR_CLIENT_SECRET: read('GOOGLE_CALENDAR_CLIENT_SECRET') || read('GOOGLE_CLIENT_SECRET'),
    MICROSOFT_CLIENT_ID: read('MICROSOFT_CLIENT_ID') || read('MS_CLIENT_ID'),
    MICROSOFT_CLIENT_SECRET: read('MICROSOFT_CLIENT_SECRET') || read('MS_CLIENT_SECRET'),
  }),
)