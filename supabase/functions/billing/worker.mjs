import { sendLicenseEmail, sendMagicLinkEmail } from '../../../licensing/mail.mjs'
import {
  dodoApiBase,
  dodoCheckoutBody,
  emailFromDodoPayment,
  paymentMatchesCatalog,
  planDodoLicense,
  readDodoEvent,
  subscriptionIdFromPayment,
  validDodoProductId,
} from '../../../licensing/dodo.mjs'
import {
  accountEntitlements,
  catalogProductIds,
  isProPlan,
  maxDevicesForUnlockPlan,
  normalizeCheckoutPlanId,
  planFromPaymentMetadata,
  planIdFromProductId,
  productIdForPlan,
  productIdFromPayment,
} from '../../../licensing/plans.mjs'
import { issueLicenseToken, normalizeEmail } from '../redeem/sign.mjs'

const ORIGIN = 'https://annotated.click'

function log(event, fields) {
  console.log(JSON.stringify({ event, ...fields }))
}

function isAllowedRedirect(value) {
  try {
    const url = new URL(value)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return false
    if (url.hostname === 'annotated.click') return true
    if (url.hostname === '127.0.0.1' || url.hostname === 'localhost') return true
    if (url.hostname.endsWith('.netlify.app')) return true
    return false
  } catch {
    return false
  }
}

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    },
  })
}

function text(body, status = 200) {
  return new Response(body, {
    status,
    headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
  })
}

export function billingPath(url) {
  const path = new URL(url).pathname.replace(/\/+$/, '') || '/'
  const match = path.match(/(?:^|\/)billing(?=\/|$)(.*)$/)
  if (!match) return path
  return match[1] || '/'
}

function bearer(request) {
  const header = request.headers.get('authorization') || ''
  const match = /^Bearer\s+(\S+)/i.exec(header)
  return match ? match[1] : ''
}

function serviceHeaders(serviceKey, extra) {
  return {
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
    'Content-Type': 'application/json',
    ...(extra || {}),
  }
}

export function createSupabaseBilling({ url, serviceKey, fetchImpl }) {
  const root = String(url || '').replace(/\/$/, '')
  const fetchFn = fetchImpl || fetch

  async function rest(path, init) {
    const response = await fetchFn(`${root}/rest/v1/${path}`, {
      method: init && init.method ? init.method : 'GET',
      body: init && init.body,
      headers: serviceHeaders(serviceKey, init && init.headers),
    })
    const payload = await response.json().catch(() => null)
    if (!response.ok) {
      const error = new Error('supabase')
      error.reason = 'unavailable'
      throw error
    }
    return payload
  }

  return {
    async userFromToken(token) {
      if (!token) return null
      const response = await fetchFn(`${root}/auth/v1/user`, {
        headers: { apikey: serviceKey, Authorization: `Bearer ${token}` },
      })
      if (!response.ok) return null
      const user = await response.json().catch(() => null)
      const email = normalizeEmail(user && user.email)
      if (!user || typeof user.id !== 'string' || !email) return null
      return { id: user.id, email }
    },
    async getOrder(id) {
      const rows = await rest(`license_orders?order_id=eq.${encodeURIComponent(id)}&select=order_id,email,license,user_id,max_devices,issued`)
      const row = Array.isArray(rows) ? rows[0] : null
      if (!row) return null
      return {
        order: row.order_id,
        email: row.email,
        license: row.license,
        userId: row.user_id || '',
        maxDevices: row.max_devices,
        issued: Number(row.issued) || 0,
      }
    },
    async ownedDodo(email) {
      const rows = await rest(`license_orders?email=eq.${encodeURIComponent(email)}&select=order_id,email,license,user_id,max_devices,issued&order=issued.desc`)
      const list = Array.isArray(rows) ? rows : []
      const row = list.find((item) => item && typeof item.order_id === 'string' && !item.order_id.startsWith('appsumo_'))
      if (!row) return null
      return { order: row.order_id, email: row.email, license: row.license, userId: row.user_id || '', maxDevices: row.max_devices }
    },
    async saveOrder(record) {
      await rest('license_orders?on_conflict=order_id', {
        method: 'POST',
        headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' },
        body: JSON.stringify({
          order_id: record.order,
          email: record.email,
          license: record.license,
          claimed: true,
          customer_id: record.customerId || '',
          issued: record.issued,
          max_devices: record.maxDevices == null ? 1 : record.maxDevices,
          user_id: record.userId || null,
        }),
      })
      const saved = await this.getOrder(record.order)
      if (!saved) {
        const error = new Error('supabase')
        error.reason = 'unavailable'
        throw error
      }
      return saved
    },
    async activeProSubscription(email) {
      const rows = await rest(
        `billing_subscriptions?email=eq.${encodeURIComponent(email)}&status=eq.active&select=subscription_id,email,user_id,plan_id,status,period_end,updated_at&order=updated_at.desc&limit=1`,
      )
      const row = Array.isArray(rows) ? rows[0] : null
      if (!row) return null
      return {
        subscriptionId: row.subscription_id,
        email: row.email,
        userId: row.user_id || '',
        planId: row.plan_id,
        status: row.status,
        periodEnd: row.period_end,
        updatedAt: Number(row.updated_at) || 0,
      }
    },
    async saveProSubscription(record) {
      await rest('billing_subscriptions?on_conflict=subscription_id', {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify({
          subscription_id: record.subscriptionId,
          email: record.email,
          user_id: record.userId || null,
          plan_id: record.planId,
          status: record.status,
          period_end: record.periodEnd,
          updated_at: record.updatedAt,
        }),
      })
      return record
    },
    async account(email, nowSeconds) {
      const orders = await rest(`license_orders?email=eq.${encodeURIComponent(email)}&select=order_id,email,license,issued,max_devices&order=issued.desc`)
      const list = Array.isArray(orders) ? orders : []
      const ids = list.map((row) => row.order_id).filter(Boolean)
      let activations = []
      if (ids.length) {
        const filter = ids.map((id) => encodeURIComponent(id)).join(',')
        const rows = await rest(`license_activations?order_id=in.(${filter})&select=order_id,device_id,device_label,activated_at,last_seen_at`)
        activations = Array.isArray(rows) ? rows : []
      }
      const subscription = await this.activeProSubscription(email)
      const shaped = {
        orders: list.map((row) => ({
          order: row.order_id,
          email: row.email,
          license: row.license,
          issued: Number(row.issued) || 0,
          maxDevices: row.max_devices,
        })),
        activations: activations.map((row) => ({
          order: row.order_id,
          deviceId: row.device_id,
          label: row.device_label || '',
          activatedAt: row.activated_at,
          lastSeenAt: row.last_seen_at,
        })),
        subscription,
      }
      return { ...shaped, ...accountEntitlements({ orders: shaped.orders, subscription, nowSeconds }) }
    },
    async deactivate({ orderId, email, deviceId }) {
      const response = await fetchFn(`${root}/rest/v1/rpc/deactivate_license_device`, {
        method: 'POST',
        headers: serviceHeaders(serviceKey),
        body: JSON.stringify({ p_order_id: orderId, p_email: email, p_device_id: deviceId }),
      })
      const payload = await response.json().catch(() => null)
      if (!response.ok || !payload || payload.ok !== true) return { ok: false, reason: 'unavailable' }
      return { ok: true }
    },
  }
}

export function createMemoryBilling(seed = []) {
  const orders = new Map(seed.map((row) => [row.order, { ...row }]))
  const activations = []
  /** @type {Map<string, object>} */
  const subscriptions = new Map()
  return {
    async userFromToken(token) {
      if (token === 'buyer-token') return { id: 'user_1', email: 'buyer@example.com' }
      return null
    },
    async getOrder(id) {
      return orders.get(id) || null
    },
    async ownedDodo(email) {
      for (const row of orders.values()) {
        if (row.email === email && !row.order.startsWith('appsumo_')) return row
      }
      return null
    },
    async saveOrder(record) {
      const existing = orders.get(record.order)
      if (existing) return existing
      const saved = { ...record, maxDevices: record.maxDevices == null ? 1 : record.maxDevices }
      orders.set(record.order, saved)
      return saved
    },
    async activeProSubscription(email) {
      for (const row of subscriptions.values()) {
        if (row.email === email && row.status === 'active') return row
      }
      return null
    },
    async saveProSubscription(record) {
      subscriptions.set(record.subscriptionId, { ...record })
      return record
    },
    async account(email, nowSeconds) {
      const owned = [...orders.values()].filter((row) => row.email === email)
      const subscription = await this.activeProSubscription(email)
      const shaped = {
        orders: owned,
        activations: activations.filter((row) => owned.some((order) => order.order === row.order)),
        subscription,
      }
      return { ...shaped, ...accountEntitlements({ orders: shaped.orders, subscription, nowSeconds }) }
    },
    async deactivate({ orderId, email, deviceId }) {
      const order = orders.get(orderId)
      if (!order || order.email !== email) return { ok: false, reason: 'unknown' }
      const index = activations.findIndex((row) => row.order === orderId && row.deviceId === deviceId)
      if (index >= 0) activations.splice(index, 1)
      return { ok: true }
    },
    seedActivation(row) {
      activations.push(row)
    },
  }
}

async function readJson(request) {
  const text = await request.text()
  if (text.length > 100_000) return { error: 'invalid' }
  try {
    const value = JSON.parse(text)
    return { value: value && typeof value === 'object' ? value : {} }
  } catch {
    return { error: 'invalid' }
  }
}

export async function handleBilling(request, env, overrides = {}) {
  const path = billingPath(request.url)
  const store = overrides.store || createSupabaseBilling({
    url: env.SUPABASE_URL,
    serviceKey: env.SUPABASE_SERVICE_ROLE_KEY,
    fetchImpl: overrides.fetchImpl,
  })
  const now = overrides.now ? overrides.now() : Math.floor(Date.now() / 1000)
  const fetchImpl = overrides.fetchImpl || fetch

  if (path === '/api/auth/magic-link' && request.method === 'POST') {
    const body = await readJson(request)
    const email = normalizeEmail(body.value && body.value.email)
    const redirectTo =
      body.value && typeof body.value.redirectTo === 'string' ? body.value.redirectTo.trim() : `${ORIGIN}/account`
    if (!email) return json({ ok: false, reason: 'email' }, 400)
    if (!isAllowedRedirect(redirectTo)) return json({ ok: false, reason: 'redirect' }, 400)
    const root = String(env.SUPABASE_URL || '').replace(/\/$/, '')
    const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY || ''
    if (!root || !serviceKey) return json({ ok: false, reason: 'unavailable' }, 503)
    // Top-level redirect_to (REST). Nested options.redirect_to is often ignored.
    const generated = await fetchImpl(`${root}/auth/v1/admin/generate_link`, {
      method: 'POST',
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        type: 'magiclink',
        email,
        redirect_to: redirectTo,
      }),
    })
    const payload = await generated.json().catch(() => null)
    const hashedToken =
      payload && typeof payload.hashed_token === 'string'
        ? payload.hashed_token
        : payload && payload.properties && typeof payload.properties.hashed_token === 'string'
          ? payload.properties.hashed_token
          : ''
    const verificationType =
      payload && typeof payload.verification_type === 'string'
        ? payload.verification_type
        : payload && payload.properties && typeof payload.properties.verification_type === 'string'
          ? payload.properties.verification_type
          : 'magiclink'
    // Email our SPA with token_hash so the click lands on /account (or /buy), not Site URL.
    // Gmail/Google prefetch of Supabase /verify was burning one-time links before the user opened them.
    let actionLink = ''
    if (hashedToken) {
      try {
        const signIn = new URL(redirectTo)
        signIn.searchParams.set('token_hash', hashedToken)
        signIn.searchParams.set('type', verificationType || 'magiclink')
        actionLink = signIn.toString()
      } catch {
        actionLink = ''
      }
    }
    if (!actionLink) {
      const rawLink =
        payload && typeof payload.action_link === 'string'
          ? payload.action_link
          : payload && payload.properties && typeof payload.properties.action_link === 'string'
            ? payload.properties.action_link
            : ''
      if (rawLink) {
        try {
          const fixed = new URL(rawLink)
          fixed.searchParams.set('redirect_to', redirectTo)
          actionLink = fixed.toString()
        } catch {
          actionLink = rawLink
        }
      }
    }
    if (!generated.ok || !actionLink) {
      log('magic_link', { ok: false, reason: 'generate' })
      return json({ ok: false, reason: 'mail' }, 502)
    }
    const mailed = await sendMagicLinkEmail({ to: email, actionLink, env, fetchImpl })
    if (!mailed.ok) {
      log('magic_link', { ok: false, reason: mailed.reason || 'mail' })
      return json({ ok: false, reason: mailed.reason || 'mail' }, mailed.reason === 'unconfigured' ? 503 : 502)
    }
    log('magic_link', { ok: true })
    return json({ ok: true })
  }

  if (path === '/api/checkout' && request.method === 'POST') {
    // Guest checkout is allowed: Dodo collects email and card on its hosted page.
    const user = await store.userFromToken(bearer(request))
    const body = await readJson(request)
    const planId = normalizeCheckoutPlanId(body.value && body.value.plan)
    if (user) {
      if (isProPlan(planId)) {
        const active = await store.activeProSubscription(user.email)
        if (active) return json({ ok: true, next: 'account' })
      } else if (planId === 'unlock1') {
        const owned = await store.ownedDodo(user.email)
        if (owned && owned.license) return json({ ok: true, next: 'account' })
      }
    }
    const productId = productIdForPlan(planId, env)
    const apiKey = env.DODO_PAYMENTS_API_KEY || ''
    if (!apiKey || !validDodoProductId(productId)) return json({ ok: false, reason: 'unavailable' }, 503)
    const response = await fetchImpl(`${dodoApiBase(env.DODO_PAYMENTS_ENV)}/checkouts`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(dodoCheckoutBody({
        productId,
        email: user ? user.email : '',
        userId: user ? user.id : '',
        returnUrl: `${ORIGIN}/account`,
        cancelUrl: `${ORIGIN}/buy`,
        plan: planId,
      })),
    })
    const payload = await response.json().catch(() => null)
    if (!response.ok || !payload || typeof payload.checkout_url !== 'string') {
      log('checkout', { ok: false, reason: 'dodo' })
      return json({ ok: false, reason: 'unavailable' }, 502)
    }
    log('checkout', { ok: true, guest: !user, plan: planId })
    return json({ ok: true, next: 'checkout', url: payload.checkout_url, plan: planId })
  }

  if (path === '/dodo/webhook' && request.method === 'POST') {
    const raw = await request.text()
    const event = await readDodoEvent(raw, {
      id: request.headers.get('webhook-id') || '',
      timestamp: request.headers.get('webhook-timestamp') || '',
      signature: request.headers.get('webhook-signature') || '',
    }, env.DODO_PAYMENTS_WEBHOOK_KEY || '', now)
    if (!event.ok) return text('invalid', 400)
    if (event.ignore) return text('ok')
    const catalogIds = catalogProductIds(env)
    if (event.kind === 'subscription' && event.subscription) {
      const sub = event.subscription
      const email = typeof sub.customer?.email === 'string' ? sub.customer.email.trim().toLowerCase() : emailFromDodoPayment(sub)
      const subscriptionId = typeof sub.subscription_id === 'string' ? sub.subscription_id : ''
      const cartProduct = productIdFromPayment(sub) || (typeof sub.product_id === 'string' ? sub.product_id : '')
      const planId = planIdFromProductId(cartProduct, env) || planFromPaymentMetadata(sub)
      if (!email || !subscriptionId || !isProPlan(planId)) return text('ok')
      const status = event.type === 'subscription.canceled' ? 'canceled' : 'active'
      const periodEnd = typeof sub.current_period_end === 'number' ? sub.current_period_end : null
      const metadata = sub.metadata && typeof sub.metadata === 'object' ? sub.metadata : {}
      const userId = typeof metadata.user_id === 'string' ? metadata.user_id : ''
      await store.saveProSubscription({
        subscriptionId,
        email,
        userId,
        planId,
        status,
        periodEnd,
        updatedAt: now,
      })
      log('webhook', { ok: true, action: 'subscription', status })
      return text('ok')
    }
    if (!event.payment) return text('ok')
    if (!paymentMatchesCatalog(event.payment, catalogIds)) return text('ok')
    const paymentProductId = productIdFromPayment(event.payment)
    const planId = planIdFromProductId(paymentProductId, env) || planFromPaymentMetadata(event.payment)
    if (isProPlan(planId)) {
      const email = emailFromDodoPayment(event.payment)
      const subscriptionId = subscriptionIdFromPayment(event.payment)
      if (!email || !subscriptionId) return text('retry', 500)
      const metadata = event.payment.metadata && typeof event.payment.metadata === 'object' ? event.payment.metadata : {}
      const userId = typeof metadata.user_id === 'string' ? metadata.user_id : ''
      const periodEnd = typeof event.payment.current_period_end === 'number' ? event.payment.current_period_end : now + 30 * 86400
      await store.saveProSubscription({
        subscriptionId,
        email,
        userId,
        planId,
        status: 'active',
        periodEnd,
        updatedAt: now,
      })
      log('webhook', { ok: true, action: 'pro', plan: planId })
      return text('ok')
    }
    const email = emailFromDodoPayment(event.payment)
    const paymentId = typeof event.payment.payment_id === 'string' ? event.payment.payment_id : ''
    if (!email || !paymentId) return text('retry', 500)
    const existing = await store.getOrder(paymentId)
    const owned = existing ? null : await store.ownedDodo(email)
    const maxDevices = maxDevicesForUnlockPlan(planId)
    const allowStack = planId !== 'unlock1'
    const plan = planDodoLicense({ paymentId, email, existingPayment: existing, owned, maxDevices, allowStack })
    if (plan.action !== 'issue') {
      log('webhook', { ok: true, action: plan.action })
      return text('ok')
    }
    const metadata = event.payment.metadata && typeof event.payment.metadata === 'object' ? event.payment.metadata : {}
    const userId = typeof metadata.user_id === 'string' ? metadata.user_id : ''
    const customer = event.payment.customer
    const customerId = customer && typeof customer.customer_id === 'string' ? customer.customer_id : ''
    let license
    try {
      license = await issueLicenseToken(env.ANNOTATED_LICENSE_PRIVATE_KEY, { email, order: paymentId, issued: now })
    } catch {
      log('webhook', { ok: false, reason: 'sign' })
      return text('retry', 500)
    }
    const saved = await store.saveOrder({
      order: paymentId,
      email,
      license,
      userId,
      customerId,
      issued: now,
      maxDevices,
    })
    const mailed = await sendLicenseEmail({ to: email, license: saved.license, env, fetchImpl })
    log('webhook', { ok: true, action: 'issue', mailed: mailed.ok === true, plan: planId, maxDevices })
    return text('ok')
  }

  if (path === '/api/account' && request.method === 'GET') {
    const user = await store.userFromToken(bearer(request))
    if (!user) return json({ ok: false, reason: 'auth' }, 401)
    const account = await store.account(user.email, now)
    return json({ ok: true, email: user.email, ...account })
  }

  if (path === '/api/account/deactivate' && request.method === 'POST') {
    const user = await store.userFromToken(bearer(request))
    if (!user) return json({ ok: false, reason: 'auth' }, 401)
    const body = await readJson(request)
    const orderId = body.value && typeof body.value.orderId === 'string' ? body.value.orderId : ''
    const deviceId = body.value && typeof body.value.deviceId === 'string' ? body.value.deviceId.trim().toLowerCase() : ''
    if (!orderId || !/^[a-f0-9]{64}$/.test(deviceId)) return json({ ok: false, reason: 'device' }, 400)
    const order = await store.getOrder(orderId)
    if (!order || order.email !== user.email) return json({ ok: false, reason: 'unknown' }, 404)
    const removed = await store.deactivate({ orderId, email: user.email, deviceId })
    if (!removed.ok) return json({ ok: false, reason: 'unavailable' }, 503)
    log('deactivate', { ok: true })
    return json({ ok: true })
  }

  return json({ ok: false, reason: 'not_found' }, 404)
}
