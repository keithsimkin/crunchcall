/** @typedef {'unlock1' | 'unlock2' | 'unlock3' | 'pro_monthly' | 'pro_annual'} CheckoutPlanId */

/** @type {Record<CheckoutPlanId, { envKey: string, legacyEnv?: string, kind: 'unlock' | 'pro', maxDevices?: number, label: string }>} */
export const CHECKOUT_PLANS = {
  unlock1: {
    envKey: 'DODO_UNLOCK1_PRODUCT_ID',
    legacyEnv: 'DODO_PAYMENTS_PRODUCT_ID',
    kind: 'unlock',
    maxDevices: 1,
    label: 'Unlock · 1 PC',
  },
  unlock2: {
    envKey: 'DODO_UNLOCK2_PRODUCT_ID',
    kind: 'unlock',
    maxDevices: 2,
    label: 'Unlock · 2 PCs',
  },
  unlock3: {
    envKey: 'DODO_UNLOCK3_PRODUCT_ID',
    kind: 'unlock',
    maxDevices: 3,
    label: 'Unlock · 3 PCs',
  },
  pro_monthly: {
    envKey: 'DODO_PRO_MONTHLY_PRODUCT_ID',
    kind: 'pro',
    label: 'Pro · monthly',
  },
  pro_annual: {
    envKey: 'DODO_PRO_ANNUAL_PRODUCT_ID',
    kind: 'pro',
    label: 'Pro · annual',
  },
}

const ALIASES = {
  unlock: 'unlock1',
  pro: 'pro_monthly',
}

/** @param {string | undefined | null} raw */
export function normalizeCheckoutPlanId(raw) {
  if (typeof raw !== 'string') return 'unlock1'
  const id = raw.trim().toLowerCase()
  if (!id) return 'unlock1'
  if (id in ALIASES) return ALIASES[id]
  if (id in CHECKOUT_PLANS) return id
  return 'unlock1'
}

/** @param {Record<string, string | undefined>} env */
export function productIdForPlan(planId, env) {
  const meta = CHECKOUT_PLANS[planId]
  if (!meta) return ''
  const primary = env[meta.envKey] || ''
  if (validProduct(primary)) return primary
  if (meta.legacyEnv) {
    const legacy = env[meta.legacyEnv] || ''
    if (validProduct(legacy)) return legacy
  }
  return ''
}

function validProduct(id) {
  return typeof id === 'string' && /^pdt_[A-Za-z0-9_]+$/.test(id)
}

/** @param {Record<string, string | undefined>} env */
export function catalogProductIds(env) {
  /** @type {string[]} */
  const ids = []
  for (const planId of Object.keys(CHECKOUT_PLANS)) {
    const id = productIdForPlan(/** @type {CheckoutPlanId} */ (planId), env)
    if (id && !ids.includes(id)) ids.push(id)
  }
  return ids
}

/** @param {CheckoutPlanId | string} productId */
export function planIdFromProductId(productId, env) {
  for (const [planId, meta] of Object.entries(CHECKOUT_PLANS)) {
    if (productIdForPlan(/** @type {CheckoutPlanId} */ (planId), env) === productId) return planId
  }
  return null
}

/** @param {unknown} payment */
export function productIdFromPayment(payment) {
  const cart = payment && typeof payment === 'object' && Array.isArray(payment.product_cart) ? payment.product_cart : []
  const item = cart.find((row) => row && typeof row.product_id === 'string')
  return item ? item.product_id : ''
}

/** @param {unknown} payment */
export function planFromPaymentMetadata(payment) {
  const metadata = payment && typeof payment === 'object' && payment.metadata && typeof payment.metadata === 'object' ? payment.metadata : null
  const plan = metadata && typeof metadata.plan === 'string' ? metadata.plan : ''
  return normalizeCheckoutPlanId(plan)
}

/** @param {CheckoutPlanId} planId */
export function maxDevicesForUnlockPlan(planId) {
  const meta = CHECKOUT_PLANS[planId]
  if (!meta || meta.kind !== 'unlock') return 1
  return meta.maxDevices || 1
}

/** @param {CheckoutPlanId} planId */
export function isProPlan(planId) {
  return CHECKOUT_PLANS[planId]?.kind === 'pro'
}

export function accountEntitlements({ orders, subscription, nowSeconds }) {
  const now = Number(nowSeconds) || Math.floor(Date.now() / 1000)
  const unlockOrders = (orders || []).filter((row) => row && row.license && typeof row.order === 'string' && !row.order.startsWith('appsumo_'))
  const hasUnlock = unlockOrders.length > 0
  let hasPro = false
  let pro = null
  if (subscription && subscription.status === 'active') {
    const end = subscription.periodEnd == null ? null : Number(subscription.periodEnd)
    if (end == null || end > now) {
      hasPro = true
      pro = {
        plan: subscription.planId || 'pro_monthly',
        status: subscription.status,
        renewalAt: end,
      }
    }
  }
  return {
    hasPro,
    entitlements: {
      unlock: hasUnlock,
      bot: hasPro,
      sync: hasPro,
    },
    pro,
  }
}