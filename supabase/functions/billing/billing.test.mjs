import crypto from 'node:crypto'
import { generateKeyPairSync } from 'node:crypto'
import { expect, test } from 'bun:test'
import { verifyLicense } from '../../../electron/license.cjs'
import { createMemoryBilling, handleBilling } from './worker.mjs'

const NOW = 1_780_000_000
const SECRET = `whsec_${Buffer.from('dodo-webhook-secret').toString('base64')}`

function keys() {
  const pair = generateKeyPairSync('ed25519')
  return {
    privateKey: pair.privateKey.export({ type: 'pkcs8', format: 'pem' }),
    publicKey: pair.publicKey.export({ type: 'spki', format: 'pem' }),
  }
}

function env(material) {
  return {
    ANNOTATED_LICENSE_PRIVATE_KEY: material.privateKey,
    DODO_PAYMENTS_API_KEY: 'dodo_test_key',
    DODO_PAYMENTS_PRODUCT_ID: 'pdt_unlock1',
    DODO_UNLOCK1_PRODUCT_ID: 'pdt_unlock1',
    DODO_UNLOCK2_PRODUCT_ID: 'pdt_unlock2',
    DODO_UNLOCK3_PRODUCT_ID: 'pdt_unlock3',
    DODO_PRO_MONTHLY_PRODUCT_ID: 'pdt_pro_monthly',
    DODO_PRO_ANNUAL_PRODUCT_ID: 'pdt_pro_annual',
    DODO_PAYMENTS_WEBHOOK_KEY: SECRET,
    DODO_PAYMENTS_ENV: 'test',
    RESEND_API_KEY: '',
    ANNOTATED_MAIL_FROM: '',
  }
}

function sign(body) {
  const id = 'msg_bill'
  const raw = Buffer.from('dodo-webhook-secret')
  const mac = crypto.createHmac('sha256', raw).update(`${id}.${NOW}.${body}`).digest('base64')
  return { 'webhook-id': id, 'webhook-timestamp': String(NOW), 'webhook-signature': `v1,${mac}` }
}

function payment(id, email, userId = 'user_1') {
  return {
    payment_id: id,
    status: 'succeeded',
    customer: { customer_id: 'cus_01abcdefgh', email },
    product_cart: [{ product_id: 'pdt_unlock1', quantity: 1 }],
    metadata: { product: 'annotated', email, user_id: userId },
  }
}

test('guest checkout opens dodo without a sign-in', async () => {
  const material = keys()
  const store = createMemoryBilling()
  let checkout
  const fetchImpl = async (_url, init) => {
    checkout = { body: JSON.parse(init.body) }
    return Response.json({ checkout_url: 'https://test.checkout.dodopayments.com/session/cks_guest' })
  }
  const response = await handleBilling(
    new Request('https://annotated.click/api/checkout', { method: 'POST' }),
    env(material),
    { store, fetchImpl, now: () => NOW },
  )
  expect(await response.json()).toEqual({
    ok: true,
    next: 'checkout',
    url: 'https://test.checkout.dodopayments.com/session/cks_guest',
    plan: 'unlock1',
  })
  expect(checkout.body.customer).toBeUndefined()
  expect(checkout.body.metadata.user_id).toBe('')
  expect(checkout.body.metadata.plan).toBe('unlock1')
  expect(JSON.stringify(checkout.body)).not.toContain('dodo_test_key')
})

test('checkout sends the signed-in buyer to dodo once, then to the account', async () => {
  const material = keys()
  const store = createMemoryBilling()
  let checkout
  const fetchImpl = async (url, init) => {
    checkout = { url, body: JSON.parse(init.body) }
    return Response.json({ checkout_url: 'https://test.checkout.dodopayments.com/session/cks_1' })
  }
  const first = await handleBilling(
    new Request('https://nnanwekmhkxcwxrbhtld.supabase.co/functions/v1/billing/api/checkout', {
      method: 'POST',
      headers: { authorization: 'Bearer buyer-token', 'content-type': 'application/json' },
      body: JSON.stringify({ plan: 'unlock1' }),
    }),
    env(material),
    { store, fetchImpl, now: () => NOW },
  )
  expect(await first.json()).toEqual({
    ok: true,
    next: 'checkout',
    url: 'https://test.checkout.dodopayments.com/session/cks_1',
    plan: 'unlock1',
  })
  expect(checkout.body.customer.email).toBe('buyer@example.com')
  expect(checkout.body.metadata.user_id).toBe('user_1')
  expect(JSON.stringify(checkout.body)).not.toContain('dodo_test_key')

  const body = JSON.stringify({ type: 'payment.succeeded', data: payment('pay_order1234', 'buyer@example.com') })
  const headers = sign(body)
  const mailed = []
  const hooked = await handleBilling(
    new Request('https://nnanwekmhkxcwxrbhtld.supabase.co/functions/v1/billing/dodo/webhook', {
      method: 'POST',
      headers,
      body,
    }),
    env(material),
    {
      store,
      now: () => NOW,
      fetchImpl: async (url, init) => {
        mailed.push(JSON.parse(init.body))
        return new Response('{}', { status: 200 })
      },
    },
  )
  expect(await hooked.text()).toBe('ok')
  const saved = await store.getOrder('pay_order1234')
  expect(saved.maxDevices).toBe(1)
  expect(saved.userId).toBe('user_1')
  expect(verifyLicense(saved.license, material.publicKey, NOW).ok).toBe(true)
  expect(mailed).toEqual([])

  const again = JSON.stringify({ type: 'payment.succeeded', data: payment('pay_second123', 'buyer@example.com') })
  const second = await handleBilling(
    new Request('https://project.supabase.co/functions/v1/billing/dodo/webhook', {
      method: 'POST',
      headers: sign(again),
      body: again,
    }),
    env(material),
    { store, now: () => NOW },
  )
  expect(second.status).toBe(200)
  expect(await store.getOrder('pay_second123')).toBeNull()

  const next = await handleBilling(
    new Request('https://annotated.click/api/checkout', {
      method: 'POST',
      headers: { authorization: 'Bearer buyer-token' },
    }),
    env(material),
    { store, fetchImpl, now: () => NOW },
  )
  expect(await next.json()).toEqual({ ok: true, next: 'account' })
})

test('an appsumo key stays on the account beside one dodo key', async () => {
  const material = keys()
  const store = createMemoryBilling([
    { order: 'appsumo_ANN-TEST-CODE-0001', email: 'buyer@example.com', license: 'annotated1.code', maxDevices: 1 },
  ])
  const body = JSON.stringify({ type: 'payment.succeeded', data: payment('pay_order1234', 'buyer@example.com') })
  const response = await handleBilling(
    new Request('https://project.supabase.co/functions/v1/billing/dodo/webhook', {
      method: 'POST',
      headers: sign(body),
      body,
    }),
    env(material),
    { store, now: () => NOW },
  )
  expect(response.status).toBe(200)
  const account = await handleBilling(
    new Request('https://annotated.click/api/account', { headers: { authorization: 'Bearer buyer-token' } }),
    env(material),
    { store, now: () => NOW },
  )
  const payload = await account.json()
  expect(payload.orders.map((row) => row.order).sort()).toEqual(['appsumo_ANN-TEST-CODE-0001', 'pay_order1234'])
})

test('magic-link emails an account URL with token_hash', async () => {
  let generateBody
  let mailed
  const fetchImpl = async (url, init) => {
    if (String(url).includes('/auth/v1/admin/generate_link')) {
      generateBody = JSON.parse(init.body)
      return Response.json({
        hashed_token: 'hash_demo',
        verification_type: 'magiclink',
        action_link:
          'https://nnanwekmhkxcwxrbhtld.supabase.co/auth/v1/verify?token=x&type=magiclink&redirect_to=https://annotated.click',
      })
    }
    if (String(url).includes('api.resend.com')) {
      mailed = JSON.parse(init.body)
      return new Response('{}', { status: 200 })
    }
    return Response.json({})
  }
  const response = await handleBilling(
    new Request('https://annotated.click/api/auth/magic-link', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'buyer@example.com', redirectTo: 'https://annotated.click/account' }),
    }),
    {
      ...env(keys()),
      SUPABASE_URL: 'https://nnanwekmhkxcwxrbhtld.supabase.co',
      SUPABASE_SERVICE_ROLE_KEY: 'service_role_test',
      RESEND_API_KEY: 're_test',
      ANNOTATED_MAIL_FROM: 'annotated <hello@annotated.click>',
    },
    { fetchImpl, now: () => NOW },
  )
  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({ ok: true })
  expect(generateBody.redirect_to).toBe('https://annotated.click/account')
  expect(mailed.text).toContain('https://annotated.click/account?token_hash=hash_demo')
  expect(mailed.text).not.toContain('supabase.co/auth/v1/verify')
})

test('the account can free a seat on its own key only', async () => {
  const material = keys()
  const store = createMemoryBilling([
    { order: 'pay_order1234', email: 'buyer@example.com', license: 'annotated1.key', maxDevices: 1 },
  ])
  store.seedActivation({ order: 'pay_order1234', deviceId: 'ab'.repeat(32), label: 'Desk' })
  const denied = await handleBilling(
    new Request('https://annotated.click/api/account/deactivate', {
      method: 'POST',
      headers: { authorization: 'Bearer buyer-token', 'content-type': 'application/json' },
      body: JSON.stringify({ orderId: 'pay_other123', deviceId: 'ab'.repeat(32) }),
    }),
    env(material),
    { store, now: () => NOW },
  )
  expect(denied.status).toBe(404)
  const removed = await handleBilling(
    new Request('https://annotated.click/api/account/deactivate', {
      method: 'POST',
      headers: { authorization: 'Bearer buyer-token', 'content-type': 'application/json' },
      body: JSON.stringify({ orderId: 'pay_order1234', deviceId: 'ab'.repeat(32) }),
    }),
    env(material),
    { store, now: () => NOW },
  )
  expect(await removed.json()).toEqual({ ok: true })
  expect((await store.account('buyer@example.com')).activations).toEqual([])
})

test('pro checkout stores subscription and exposes hasPro on account', async () => {
  const material = keys()
  const store = createMemoryBilling()
  let checkout
  const fetchImpl = async (url, init) => {
    checkout = { url, body: JSON.parse(init.body) }
    return Response.json({ checkout_url: 'https://test.checkout.dodopayments.com/session/cks_pro' })
  }
  const started = await handleBilling(
    new Request('https://annotated.click/api/checkout', {
      method: 'POST',
      headers: { authorization: 'Bearer buyer-token', 'content-type': 'application/json' },
      body: JSON.stringify({ plan: 'pro' }),
    }),
    env(material),
    { store, fetchImpl, now: () => NOW },
  )
  expect(await started.json()).toEqual({
    ok: true,
    next: 'checkout',
    url: 'https://test.checkout.dodopayments.com/session/cks_pro',
    plan: 'pro_monthly',
  })
  expect(checkout.body.product_cart[0].product_id).toBe('pdt_pro_monthly')
  expect(checkout.body.metadata.plan).toBe('pro_monthly')

  const body = JSON.stringify({
    type: 'payment.succeeded',
    data: {
      payment_id: 'pay_pro_1',
      subscription_id: 'sub_pro_1',
      customer: { customer_id: 'cus_pro', email: 'buyer@example.com' },
      product_cart: [{ product_id: 'pdt_pro_monthly', quantity: 1 }],
      metadata: { product: 'annotated', email: 'buyer@example.com', user_id: 'user_1', plan: 'pro_monthly' },
      current_period_end: NOW + 2_592_000,
    },
  })
  const hooked = await handleBilling(
    new Request('https://annotated.click/dodo/webhook', {
      method: 'POST',
      headers: sign(body),
      body,
    }),
    env(material),
    { store, now: () => NOW },
  )
  expect(await hooked.text()).toBe('ok')
  const account = await handleBilling(
    new Request('https://annotated.click/api/account', { headers: { authorization: 'Bearer buyer-token' } }),
    env(material),
    { store, now: () => NOW },
  )
  const payload = await account.json()
  expect(payload.hasPro).toBe(true)
  expect(payload.entitlements).toEqual({ unlock: false, bot: true, sync: true })
  expect(payload.pro?.plan).toBe('pro_monthly')
})

test('unlock2 webhook sets max_devices to two', async () => {
  const material = keys()
  const store = createMemoryBilling()
  const body = JSON.stringify({
    type: 'payment.succeeded',
    data: {
      payment_id: 'pay_unlock2',
      customer: { customer_id: 'cus_2', email: 'buyer@example.com' },
      product_cart: [{ product_id: 'pdt_unlock2', quantity: 1 }],
      metadata: { product: 'annotated', email: 'buyer@example.com', user_id: 'user_1', plan: 'unlock2' },
    },
  })
  const response = await handleBilling(
    new Request('https://annotated.click/dodo/webhook', {
      method: 'POST',
      headers: sign(body),
      body,
    }),
    env(material),
    { store, now: () => NOW },
  )
  expect(response.status).toBe(200)
  expect((await store.getOrder('pay_unlock2')).maxDevices).toBe(2)
})
