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

const ENV_NAMES = [
  'SUPABASE_URL',
  'SUPABASE_SERVICE_ROLE_KEY',
  'AUTOMATIONS_TOKEN_KEY',
  'AUTOMATIONS_PUBLIC_URL',
  'SLACK_CLIENT_ID',
  'SLACK_CLIENT_SECRET',
  'NOTION_CLIENT_ID',
  'NOTION_CLIENT_SECRET',
  'LINEAR_CLIENT_ID',
  'LINEAR_CLIENT_SECRET',
  'HUBSPOT_CLIENT_ID',
  'HUBSPOT_CLIENT_SECRET',
] as const

edge.serve((request) => {
  const env: Record<string, string> = {}
  for (const name of ENV_NAMES) env[name] = read(name)
  if (!env.AUTOMATIONS_PUBLIC_URL) env.AUTOMATIONS_PUBLIC_URL = 'https://annotated.click'
  return handleAutomations(request, env)
})