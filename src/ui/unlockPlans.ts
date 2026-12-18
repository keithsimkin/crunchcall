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
    blurb: 'Full annotated subscription: coaching, sync, meeting bot, and automations.',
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

export type PricingTierId = 'pro_monthly' | 'pro_annual'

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
    id: 'pro_monthly',
    name: 'Pro',
    price: 'Subscription',
    cadence: 'per month',
    blurb: 'Meeting notes, live coaching, sync, bot, and automations — one subscription.',
    cta: 'Start Pro',
    featured: true,
    recommend: 'Start here',
    checkoutPlan: 'pro_monthly',
    items: [
      'Live coaching overlay mid-call',
      'Desktop capture plus optional cloud bot',
      'Synced meeting library across devices',
      'Ask across your notes and calendar',
      'Automations into Slack, Notion, Linear, and HubSpot',
      'Calendar auto-join, imports, and hosted MCP',
    ],
  },
  {
    id: 'pro_annual',
    name: 'Pro Annual',
    price: 'Subscription',
    cadence: 'per year',
    blurb: 'Same Pro product billed yearly when annual checkout is configured.',
    cta: 'Start annual',
    featured: false,
    checkoutPlan: 'pro_annual',
    items: [
      'Everything in Pro',
      'One yearly renewal',
      'Same coaching, bot, sync, and automations',
    ],
  },
]

export function normalizeCheckoutPlan(raw: string | null | undefined): CheckoutPlanId {
  const id = (raw || '').trim().toLowerCase()
  if (id === 'pro' || id === 'pro_monthly') return 'pro_monthly'
  if (id === 'pro_annual') return 'pro_annual'
  if (id === 'unlock') return 'unlock1'
  if (id === 'unlock1' || id === 'unlock2' || id === 'unlock3') return id
  return 'pro_monthly'
}

export function buyUrl(plan: CheckoutPlanId = 'pro_monthly'): string {
  const params = new URLSearchParams({ plan })
  return `https://annotated.click/buy?${params.toString()}`
}
