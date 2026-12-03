import { useMemo, useState } from 'react'
import { accountRequest, authConfig, captureAuthHash, readSession, sendMagicLink, type AuthSession } from './siteAuth'
import { normalizeCheckoutPlan, PRICING_TIERS, PRO_PLANS, UNLOCK_PC_PLANS, type CheckoutPlanId } from './unlockPlans'
import './account.css'

function planFromLocation(): CheckoutPlanId {
  if (typeof window === 'undefined') return 'unlock1'
  const params = new URLSearchParams(window.location.search)
  return normalizeCheckoutPlan(params.get('plan'))
}

export function BuyPage() {
  const [session, setSession] = useState<AuthSession | null>(() => captureAuthHash() || readSession())
  const [email, setEmail] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [planId, setPlanId] = useState<CheckoutPlanId>(() => planFromLocation())
  const ready = authConfig().ready

  const planSummary = useMemo(() => {
    const unlock = UNLOCK_PC_PLANS.find((row) => row.id === planId)
    const pro = PRO_PLANS.find((row) => row.id === planId)
    return unlock || pro || UNLOCK_PC_PLANS[0]
  }, [planId])

  const localTier = PRICING_TIERS.find((tier) => tier.id === 'local')
  const proTier = PRICING_TIERS.find((tier) => tier.id === 'pro')
  const unlockTier = PRICING_TIERS.find((tier) => tier.id === 'unlock')

  async function sendLink() {
    setBusy(true)
    setError('')
    setMessage('')
    const result = await sendMagicLink(email.trim(), 'https://annotated.click/buy')
    setBusy(false)
    if (!result.ok) {
      setError(result.reason === 'config' ? 'Sign-in is not set up on this site yet.' : 'The email could not be sent. Try again.')
      return
    }
    setMessage('Check that inbox for a sign-in link. It brings you back here.')
  }

  async function continueToPayment() {
    if (!session) return
    setBusy(true)
    setError('')
    const { response, payload } = await accountRequest('/api/checkout', session, {
      method: 'POST',
      body: JSON.stringify({ plan: planId }),
    })
    setBusy(false)
    if (response.status === 401) {
      setSession(null)
      setError('That sign-in expired. Request a new link.')
      return
    }
    if (!payload || payload.ok !== true) {
      setError('Payment could not start. Try again in a moment.')
      return
    }
    if (payload.next === 'account') {
      window.location.assign('/account')
      return
    }
    if (typeof payload.url === 'string') window.location.assign(payload.url)
  }

  return (
    <div className="account-page">
      <main>
        <h1>Buy annotated</h1>
        <p className="lede">
          Local notes stay free on this PC. Choose Unlock (one-time, on-device coaching) or Pro (subscription placeholders
          for sync and bot — not shipped yet).
        </p>

        <section className="buy-plan-matrix" aria-labelledby="buy-plan-matrix-title">
          <h2 id="buy-plan-matrix-title">Plans</h2>
          <div className="buy-plan-grid">
            <article>
              <h3>{localTier?.name}</h3>
              <p>{localTier?.blurb}</p>
            </article>
            <article>
              <h3>{proTier?.name}</h3>
              <p>{proTier?.blurb}</p>
            </article>
            <article>
              <h3>{unlockTier?.name}</h3>
              <p>{unlockTier?.blurb}</p>
            </article>
          </div>
        </section>

        <label htmlFor="plan">Checkout SKU</label>
        <select
          id="plan"
          value={planId}
          onChange={(event) => setPlanId(normalizeCheckoutPlan(event.target.value))}
          disabled={busy}
        >
          <optgroup label="Unlock · one time">
            {UNLOCK_PC_PLANS.map((plan) => (
              <option key={plan.id} value={plan.id}>
                {plan.name} — {plan.price} {plan.cadence}
              </option>
            ))}
          </optgroup>
          <optgroup label="Pro · subscription">
            {PRO_PLANS.map((plan) => (
              <option key={plan.id} value={plan.id}>
                {plan.name} — {plan.cadence}
              </option>
            ))}
          </optgroup>
        </select>
        <p className="buy-plan-blurb">{planSummary.blurb}</p>

        {!ready ? <p className="alert">Sign-in is not set up on this site yet.</p> : null}
        {!session ? (
          <form
            onSubmit={(event) => {
              event.preventDefault()
              void sendLink()
            }}
          >
            <label htmlFor="email">Email</label>
            <input id="email" type="email" autoComplete="email" required value={email} onChange={(event) => setEmail(event.target.value)} />
            <button type="submit" disabled={busy || !ready}>
              Email me a sign-in link
            </button>
            {message ? <p>{message}</p> : null}
            {error ? <p className="alert">{error}</p> : null}
          </form>
        ) : (
          <form
            onSubmit={(event) => {
              event.preventDefault()
              void continueToPayment()
            }}
          >
            <p>
              Signed in. Continue to Dodo checkout for <strong>{planSummary.name}</strong>, or open the account if you
              already bought it.
            </p>
            <button type="submit" disabled={busy}>
              Continue to payment
            </button>
            {error ? <p className="alert">{error}</p> : null}
          </form>
        )}
      </main>
    </div>
  )
}