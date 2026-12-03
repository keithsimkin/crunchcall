export type CheckoutPlanId = 'unlock1' | 'unlock2' | 'unlock3' | 'pro_monthly' | 'pro_annual'

export type UnlockPlanCard = {
  id: CheckoutPlanId
  name: string
  price: string
  cadence: string
  blurb: string
  envVar: string
}

/** Dodo product ids are configured server-side; labels here match Buy / landing copy. */
export const UNLOCK_PC_PLANS: UnlockPlanCard[] = [
  {
    id: 'unlock1',
    name: 'Unlock · 1 PC',
    price: '$35',
    cadence: 'one time',
    blurb: 'Live coaching overlay and Markdown export on one Windows PC.',
    envVar: 'DODO_UNLOCK1_PRODUCT_ID (falls back to DODO_PAYMENTS_PRODUCT_ID)',
  },
  {
    id: 'unlock2',
    name: 'Unlock · 2 PCs',
    price: 'TBD',
    cadence: 'one time',
    blurb: 'Same Unlock features on two Windows PCs under one purchase.',
    envVar: 'DODO_UNLOCK2_PRODUCT_ID',
  },
  {
    id: 'unlock3',
    name: 'Unlock · 3 PCs',
    price: 'TBD',
    cadence: 'one time',
    blurb: 'Same Unlock features on three Windows PCs under one purchase.',
    envVar: 'DODO_UNLOCK3_PRODUCT_ID',
  },
]

export const PRO_PLANS: UnlockPlanCard[] = [
  {
    id: 'pro_monthly',
    name: 'Pro',
    price: 'TBD',
    cadence: 'per month',
    blurb: 'Cloud sync and meeting bot features (subscription; desktop Unlock still optional).',
    envVar: 'DODO_PRO_MONTHLY_PRODUCT_ID',
  },
  {
    id: 'pro_annual',
    name: 'Pro',
    price: 'TBD',
    cadence: 'per year',
    blurb: 'Annual Pro subscription when configured in Dodo.',
    envVar: 'DODO_PRO_ANNUAL_PRODUCT_ID',
  },
]

export type PricingTierId = 'local' | 'pro' | 'unlock'

export type PricingTier = {
  id: PricingTierId
  name: string
  price: string
  cadence: string
  blurb: string
  cta: string
  featured: boolean
  recommend?: string
  checkoutPlan?: CheckoutPlanId
  items: string[]
}

export const PRICING_TIERS: PricingTier[] = [
  {
    id: 'local',
    name: 'Local',
    price: 'Free',
    cadence: 'on this PC',
    blurb: 'Privacy path: notes on this PC, no account, no meeting bot.',
    cta: 'Open the app',
    featured: false,
    items: [
      'Capture on this PC, with no guest in the meeting',
      'On-device transcription',
      'Local summaries and action items',
      'Ask across notes on this PC',
      'Searchable local history',
      'No account required',
    ],
  },
  {
    id: 'pro',
    name: 'Pro',
    price: 'Subscription',
    cadence: 'monthly or annual',
    blurb: 'Cloud sync, meeting bot, automations, and Ask across your account — beside Local or Unlock.',
    cta: 'Start Pro',
    featured: false,
    checkoutPlan: 'pro_monthly',
    items: [
      'Signed-in account and synced meeting library',
      'Optional cloud bot for Zoom, Meet, Teams, and Webex',
      'Calendar auto-join and meeting imports',
      'Automations into Slack, Notion, Linear, and HubSpot',
      'Hosted MCP plus mobile access as it ships',
    ],
  },
  {
    id: 'unlock',
    name: 'Unlock',
    price: 'From $35',
    cadence: 'one time',
    blurb: 'The full notepad on this PC, including coaching while the call is still open.',
    cta: 'Buy Unlock',
    featured: true,
    recommend: 'Recommended if the calls are the job',
    checkoutPlan: 'unlock1',
    items: [
      'Everything in Local',
      'Live coaching overlay',
      'Screen-share-safe cues',
      'Markdown export of the notes',
      'One-time payment · 1, 2, or 3 PC SKUs',
    ],
  },
]

export function normalizeCheckoutPlan(raw: string | null | undefined): CheckoutPlanId {
  const id = (raw || '').trim().toLowerCase()
  if (id === 'pro') return 'pro_monthly'
  if (id === 'unlock') return 'unlock1'
  if (id === 'unlock2' || id === 'unlock3' || id === 'pro_annual' || id === 'pro_monthly') return id
  return 'unlock1'
}

export function buyUrl(plan: CheckoutPlanId = 'unlock1'): string {
  const params = new URLSearchParams({ plan })
  return `https://annotated.click/buy?${params.toString()}`
}