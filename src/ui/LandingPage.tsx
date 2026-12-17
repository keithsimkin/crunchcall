import { useEffect, useId, useState, type ReactNode } from 'react'
import { WINDOWS_INSTALLER_URL } from './download'
import { DownloadIcon, LogoMark } from './icons'
import { BUY_URL } from './useLicense'
import { legalCopy, SUPPORT_EMAIL, type LegalKind } from './legalCopy'
import { buyUrl, PRICING_TIERS, type CheckoutPlanId } from './unlockPlans'
import './LandingPage.css'

type Surface = 'list' | 'live' | 'settings'

type LandingPageProps = {
  onOpenApp: (next?: Surface) => void
}

type InfoSheet =
  | { kind: 'legal'; doc: LegalKind }
  | { kind: 'note'; id: 'data' | 'nobot' | 'support' | 'help' | 'bug' | 'feature' }

const noteCopy: Record<
  Extract<InfoSheet, { kind: 'note' }>['id'],
  { title: string; body: string[]; email?: boolean }
> = {
  data: {
    title: 'Local when you want it',
    body: [
      'Local mode keeps capture, transcription, and the first draft of your notes on this Windows PC — no account required.',
      'Pro sync and the optional meeting bot store cloud meetings in your annotated account. Bring-your-own keys still only see text.',
    ],
  },
  nobot: {
    title: 'Bot optional',
    body: [
      'Local capture never joins Zoom, Meet, Teams, or Webex as a guest — it listens on this PC.',
      'Pro can send a cloud bot when you want calendar auto-join or capture without the desktop app running.',
    ],
  },
  support: {
    title: 'Get support',
    body: ['Email us and we will help.'],
    email: true,
  },
  help: {
    title: 'Help center',
    body: ['We do not have a separate help site yet. Email us with what you need.'],
    email: true,
  },
  bug: {
    title: 'Report a bug',
    body: ['Tell us what happened, what you expected, and your Windows version if you can.'],
    email: true,
  },
  feature: {
    title: 'Request a feature',
    body: ['Tell us what would make annotated more useful for your calls.'],
    email: true,
  },
}

const callPlatforms = [
  { id: 'zoom', name: 'Zoom', src: '/logos/zoom.svg', wide: true },
  { id: 'meet', name: 'Google Meet', src: '/logos/meet.svg' },
  { id: 'teams', name: 'Microsoft Teams', src: '/logos/teams.svg' },
  { id: 'slack', name: 'Slack', src: '/logos/slack.svg' },
  { id: 'webex', name: 'Webex', src: '/logos/webex.svg' },
] as const

const integrations = [
  { name: 'Claude', src: '/logos/claude.svg' },
  { name: 'ChatGPT', src: '/logos/chatgpt.svg' },
  { name: 'Cursor', src: '/logos/cursor.svg' },
  { name: 'Gemini', src: '/logos/gemini.svg' },
  { name: 'Slack', src: '/logos/slack.svg' },
  { name: 'Zoom', src: '/logos/zoom.svg' },
  { name: 'Meet', src: '/logos/meet.svg' },
  { name: 'Teams', src: '/logos/teams.svg' },
] as const

const featureRows: {
  id: string
  tone: 'sage' | 'sky'
  flip?: boolean
  title: string
  body: string
  cta: string
  href: string
  img: string
  alt: string
}[] = [
  {
    id: 'notes',
    tone: 'sage',
    title: 'Meticulous, organized notes',
    body: 'Summary, owners, and due dates written for you after every call — searchable on this PC or synced on Pro.',
    cta: 'See notes',
    href: '#notes',
    img: '/landing/shot-notes-focus.png?v=desk',
    alt: 'Meeting notes with summary, takeaways, and next steps.',
  },
  {
    id: 'coaching',
    tone: 'sky',
    flip: true,
    title: 'Live coaching while the call is open',
    body: 'Quiet mid-call cues for talk ratio, missing dates, and stacked questions — hidden from screen share.',
    cta: 'See coaching',
    href: '#coaching',
    img: '/landing/shot-coaching-focus.png?v=desk',
    alt: 'Live coaching cues beside the transcript.',
  },
  {
    id: 'ask',
    tone: 'sage',
    title: 'Ask across every meeting',
    body: 'Tag people, projects, or skills and get answers from local notes or your synced Pro library.',
    cta: 'Try Ask',
    href: '#ask',
    img: '/landing/shot-ask.png?v=desk',
    alt: 'Ask chat answering from meeting notes.',
  },
  {
    id: 'automations',
    tone: 'sky',
    flip: true,
    title: 'Automate the work after the call',
    body: 'Push summaries and next steps into Slack, Notion, Linear, HubSpot, or a webhook — Pro workflow tools.',
    cta: 'See tools',
    href: '#toolkit',
    img: '/landing/shot-hero.png?v=home',
    alt: 'annotated meeting library on Home.',
  },
]

const toolkit: { id: string; title: string; body: string }[] = [
  {
    id: 'bot',
    title: 'Meeting bot',
    body: 'Optional Pro bot joins Zoom, Meet, Teams, or Webex when you are not capturing on the desktop.',
  },
  {
    id: 'sync',
    title: 'Cloud library',
    body: 'Sign in to sync meetings, notes, and action items across desktop, web, and mobile.',
  },
  {
    id: 'calendar',
    title: 'Calendar auto-join',
    body: 'Connect Google Calendar and let annotated schedule the bot for the meetings you choose.',
  },
  {
    id: 'imports',
    title: 'Imports',
    body: 'Bring history from Fireflies, Fathom, Granola, and Read AI into one searchable library.',
  },
  {
    id: 'mcp',
    title: 'MCP',
    body: 'Local or hosted MCP so Claude, Cursor, and ChatGPT can read meetings without shipping audio.',
  },
  {
    id: 'skills',
    title: 'Ask skills',
    body: 'Tag people, projects, skills, or meetings in Ask so answers stay tight to the work that matters.',
  },
]

const faqs: { q: string; a: string }[] = [
  {
    q: 'Can I use annotated without a bot?',
    a: 'Yes. Local mode captures on this Windows PC with no guest in the call and no account. Pro adds an optional cloud bot when you want calendar auto-join or capture without the desktop app.',
  },
  {
    q: 'Is annotated still local-first?',
    a: 'Local stays free and on-device by default. Pro is optional for sync, bot, automations, and cloud Ask. Unlock is a one-time purchase for live coaching on this PC.',
  },
  {
    q: 'How is this different from Circleback?',
    a: 'Circleback is a cloud notetaker with bot, automations, and company search. annotated matches that lane on Pro, keeps a true Local path, and ships live coaching Unlock on Windows.',
  },
  {
    q: 'What platforms do you support?',
    a: 'Desktop capture works beside Zoom, Google Meet, Microsoft Teams, Slack huddles, and Webex. Pro bot join covers the same major platforms.',
  },
  {
    q: 'Do you train models on customer data?',
    a: 'No. Local audio stays on this PC unless you choose a cloud speech path. Bring-your-own keys only ever see text.',
  },
]

const plans: {
  id: string
  name: string
  price: string
  cadence: string
  blurb: string
  cta: string
  featured: boolean
  recommend?: string
  comingSoon?: boolean
  buy?: boolean
  checkoutPlan?: CheckoutPlanId
  items: string[]
}[] = PRICING_TIERS.map((tier) => ({
  id: tier.id,
  name: tier.name,
  price: tier.price,
  cadence: tier.cadence,
  blurb: tier.blurb,
  cta: tier.cta,
  featured: tier.featured,
  recommend: tier.recommend,
  buy: tier.id === 'unlock' || tier.id === 'pro',
  checkoutPlan: tier.checkoutPlan,
  items: tier.items,
}))

function Kicker({ children }: { children: ReactNode }) {
  return <p className="lp-kicker">{children}</p>
}

function Check() {
  return (
    <svg className="lp-check" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
      <circle cx="8" cy="8" r="7" fill="none" stroke="currentColor" strokeWidth="1.2" />
      <path
        d="M4.8 8.2 7 10.3l4.2-4.6"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

function CompareMark({ yes, us }: { yes: boolean; us?: boolean }) {
  return (
    <td className={us ? 'is-us' : undefined}>
      <span className={yes ? 'lp-mark is-yes' : 'lp-mark is-no'} aria-label={yes ? 'Yes' : 'No'}>
        {yes ? (
          <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
            <path
              d="M4.2 9.2 7.3 12.2 13.8 5.5"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        ) : (
          <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
            <path
              d="M5.2 5.2 12.8 12.8M12.8 5.2 5.2 12.8"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
            />
          </svg>
        )}
      </span>
    </td>
  )
}

function BrandHead({ name, src, us }: { name: string; src?: string; us?: boolean }) {
  return (
    <th scope="col" className={us ? 'is-us' : undefined}>
      <span className="lp-compare-name">
        <span className={src ? 'lp-compare-logo' : 'lp-compare-logo is-mark'}>
          {src ? (
            <img src={src} alt="" className={src.endsWith('.png') ? 'is-fill' : undefined} />
          ) : (
            <LogoMark size={40} />
          )}
        </span>
        {name}
      </span>
    </th>
  )
}

function InfoDialog({ sheet, onClose }: { sheet: InfoSheet; onClose: () => void }) {
  const titleId = useId()
  const legal = sheet.kind === 'legal' ? legalCopy[sheet.doc] : null
  const note = sheet.kind === 'note' ? noteCopy[sheet.id] : null
  const title = legal?.title ?? note?.title ?? ''

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = prev
    }
  }, [onClose])

  return (
    <div className="lp-info">
      <button type="button" className="lp-info-scrim" aria-label="Close" onClick={onClose} />
      <div className="lp-info-sheet" role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <header className="lp-info-head">
          <div>
            <h2 id={titleId}>{title}</h2>
            {legal ? <p className="lp-info-meta">Last updated {legal.updated}.</p> : null}
          </div>
          <button type="button" className="lp-info-x" onClick={onClose} aria-label="Close">
            ×
          </button>
        </header>
        <div className="lp-info-body">
          {legal
            ? legal.sections.map((section) => (
                <section key={section.heading}>
                  <h3>{section.heading}</h3>
                  {section.body.map((paragraph) => (
                    <p key={paragraph}>{paragraph}</p>
                  ))}
                </section>
              ))
            : null}
          {note
            ? note.body.map((paragraph) => (
                <p key={paragraph}>{paragraph}</p>
              ))
            : null}
          {note?.email ? (
            <p className="lp-info-email">
              <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>
            </p>
          ) : null}
        </div>
      </div>
    </div>
  )
}

export function LandingPage({ onOpenApp }: LandingPageProps) {
  const [menuOpen, setMenuOpen] = useState(false)
  const [info, setInfo] = useState<InfoSheet | null>(null)
  const [openFaq, setOpenFaq] = useState<number | null>(0)

  useEffect(() => {
    const body = document.body
    const prevBg = body.style.backgroundColor
    body.style.backgroundColor = '#f3f5f7'
    return () => {
      body.style.backgroundColor = prevBg
    }
  }, [])

  useEffect(() => {
    const id = window.location.hash.replace('#', '')
    if (!id || id === 'top') return
    const target = document.getElementById(id)
    if (!target) return
    const nav = document.querySelector<HTMLElement>('.lp-nav')
    const clearance = (nav?.getBoundingClientRect().height ?? 72) + 16
    const top = Math.max(0, window.scrollY + target.getBoundingClientRect().top - clearance)
    window.scrollTo({ top, behavior: 'auto' })
  }, [])

  useEffect(() => {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const nodes = Array.from(document.querySelectorAll<HTMLElement>('.lp-reveal'))
    if (reduce) {
      nodes.forEach((node) => node.classList.add('is-visible'))
      return
    }
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible')
            observer.unobserve(entry.target)
          }
        })
      },
      { threshold: 0.12, rootMargin: '0px 0px -40px 0px' },
    )
    nodes.forEach((node) => observer.observe(node))
    return () => observer.disconnect()
  }, [])

  function go(id: string) {
    setMenuOpen(false)
    const target = document.getElementById(id)
    if (!target) return
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const behavior: ScrollBehavior = reduce ? 'auto' : 'smooth'
    const nav = document.querySelector<HTMLElement>('.lp-nav')
    const clearance = (nav?.getBoundingClientRect().height ?? 72) + 16
    const top = Math.max(0, window.scrollY + target.getBoundingClientRect().top - clearance)
    window.scrollTo({ top, behavior })
  }

  return (
    <div className="landing">
      <header className={menuOpen ? 'lp-nav open' : 'lp-nav'}>
        <a
          className="lp-brand"
          href="#top"
          onClick={(event) => {
            event.preventDefault()
            go('top')
          }}
        >
          <LogoMark />
          <span>
            annotated<span className="lp-brand-dot">.</span>
          </span>
        </a>
        <button
          type="button"
          className="lp-menu"
          aria-expanded={menuOpen}
          aria-controls="lp-sections"
          onClick={() => setMenuOpen((open) => !open)}
        >
          Menu
        </button>
        <nav id="lp-sections" aria-label="Page">
          <a
            href="#product"
            onClick={(event) => {
              event.preventDefault()
              go('product')
            }}
          >
            Features
          </a>
          <a
            href="#toolkit"
            onClick={(event) => {
              event.preventDefault()
              go('toolkit')
            }}
          >
            Tools
          </a>
          <a
            href="#pricing"
            onClick={(event) => {
              event.preventDefault()
              go('pricing')
            }}
          >
            Pricing
          </a>
        </nav>
        <div className="lp-nav-actions">
          <a className="lp-nav-link" href="/account">
            Log in
          </a>
          <a className="lp-nav-cta" href={WINDOWS_INSTALLER_URL}>
            <DownloadIcon className="lp-nav-ico" />
            Get annotated
          </a>
        </div>
      </header>

      <main>
        <section className="lp-hero" id="top">
          <a className="lp-badge" href="#product" onClick={(event) => { event.preventDefault(); go('product') }}>
            <span className="lp-badge-new">New</span>
            <span>Local free · Pro cloud · live coaching</span>
          </a>
          <p className="lp-hero-brand">annotated</p>
          <h1>
            Unforgettable
            <br />
            {' '}meeting notes
          </h1>
          <p className="lp-hero-sub">
            AI-powered notes, live coaching, automations, and search — local on this PC, or Pro with an optional bot.
          </p>
          <ul className="lp-proof">
            <li>
              <a
                href="#compare"
                onClick={(event) => {
                  event.preventDefault()
                  go('compare')
                }}
              >
                Built to stand next to Circleback
              </a>
            </li>
            <li>Windows-first desktop</li>
            <li>Bot optional</li>
          </ul>
          <div className="lp-hero-actions">
            <button type="button" className="lp-btn lp-btn-primary" onClick={() => onOpenApp('list')}>
              Open the app
            </button>
            <a className="lp-btn lp-btn-secondary" href={WINDOWS_INSTALLER_URL}>
              Download for Windows
            </a>
          </div>
        </section>

        <section className="lp-product-frame lp-reveal" aria-label="Product preview">
          <div className="lp-product-shell">
            <img
              src="/landing/shot-hero.png?v=home"
              alt="annotated Home with meeting history on Windows."
            />
          </div>
        </section>

        <section className="lp-logos lp-reveal" aria-label="Call platforms">
          <p>Works beside the calls you already take</p>
          <ul>
            {callPlatforms.map((brand) => (
              <li key={brand.id}>
                <img
                  src={brand.src}
                  alt=""
                  className={brand.wide ? 'is-wide' : undefined}
                  width={brand.wide ? 84 : 28}
                  height={28}
                />
                <span>{brand.name}</span>
              </li>
            ))}
          </ul>
        </section>

        <section className="lp-section lp-reveal" id="product" aria-labelledby="product-title">
          <Kicker>Product</Kicker>
          <h2 id="product-title">Get the most out of every meeting</h2>
          <p className="lp-lede">
            annotated captures and organizes context from your conversations — with coaching in the call, and cloud
            tools when the work leaves this PC.
          </p>

          <div className="lp-feature-rows">
            {featureRows.map((row) => (
              <article
                key={row.id}
                id={row.id}
                className={['lp-feature-row', row.flip ? 'is-flip' : '', `tone-${row.tone}`].filter(Boolean).join(' ')}
              >
                <div className="lp-feature-panel">
                  <img src={row.img} alt={row.alt} />
                </div>
                <div className="lp-feature-copy">
                  <h3>{row.title}</h3>
                  <p>{row.body}</p>
                  <a
                    className="lp-text-link"
                    href={row.href}
                    onClick={(event) => {
                      event.preventDefault()
                      go(row.href.replace('#', ''))
                    }}
                  >
                    {row.cta}
                  </a>
                </div>
              </article>
            ))}
          </div>
        </section>

        <section className="lp-section lp-reveal" id="toolkit" aria-labelledby="toolkit-title">
          <Kicker>Tools & skills</Kicker>
          <h2 id="toolkit-title">The rest of the meeting stack</h2>
          <p className="lp-lede">
            Local keeps privacy simple. Pro layers on bot, sync, automations, imports, and Ask skills.
          </p>
          <div className="lp-toolkit">
            {toolkit.map((item) => (
              <article key={item.id}>
                <h3>{item.title}</h3>
                <p>{item.body}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="lp-security lp-reveal" aria-labelledby="security-title">
          <Kicker>Security</Kicker>
          <h2 id="security-title">Private when you want it. Connected when you need it.</h2>
          <p className="lp-lede">
            Local mode never requires an account. Pro cloud features are opt-in. Bring-your-own keys only see text.
          </p>
          <blockquote>
            <p>
              annotated should feel like safety gear for meetings — notes you trust, coaching when it still matters,
              and a cloud path that does not erase the local default.
            </p>
          </blockquote>
          <div className="lp-security-actions">
            <button type="button" onClick={() => setInfo({ kind: 'note', id: 'data' })}>
              Local when you want it
            </button>
            <button type="button" onClick={() => setInfo({ kind: 'note', id: 'nobot' })}>
              Bot optional
            </button>
          </div>
        </section>

        <section className="lp-section lp-reveal" id="connect" aria-labelledby="connect-title">
          <Kicker>Connect</Kicker>
          <h2 id="connect-title">Connected to the rest of your work</h2>
          <p className="lp-lede">
            Local MCP on this PC. Hosted MCP for Pro. Automations into the tools your team already uses.
          </p>
          <ul className="lp-integrations">
            {integrations.map((item) => (
              <li key={item.name}>
                <img src={item.src} alt="" />
                <span>{item.name}</span>
              </li>
            ))}
            <li className="is-text">Notion</li>
            <li className="is-text">Linear</li>
            <li className="is-text">HubSpot</li>
            <li className="is-text">Zapier</li>
            <li className="is-text">MCP</li>
            <li className="is-text">Webhooks</li>
          </ul>
        </section>

        <section className="lp-section lp-reveal" id="compare" aria-labelledby="compare-title">
          <Kicker>Compare</Kicker>
          <h2 id="compare-title">Next to Circleback and the other notepads</h2>
          <p className="lp-lede">
            Circleback is the cloud notetaker with bot, automations, and company search. annotated matches that lane on
            Pro, keeps a true Local path, and still ships live coaching Unlock on Windows.
          </p>
          <div className="lp-compare-scroll">
            <table className="lp-compare">
              <thead>
                <tr>
                  <th scope="col">
                    <span className="lp-sr">Point of comparison</span>
                  </th>
                  <BrandHead name="annotated" us />
                  <BrandHead name="Circleback" />
                  <BrandHead name="Granola" src="/logos/granola.png" />
                  <BrandHead name="Otter" src="/logos/otter.svg" />
                  <BrandHead name="Fireflies" src="/logos/fireflies.svg" />
                </tr>
              </thead>
              <tbody>
                <tr>
                  <th scope="row">Meeting bot</th>
                  <td className="is-us">Optional (Pro)</td>
                  <CompareMark yes />
                  <CompareMark yes={false} />
                  <td>Often</td>
                  <td>Often</td>
                </tr>
                <tr>
                  <th scope="row">Local / no-account mode</th>
                  <CompareMark us yes />
                  <CompareMark yes={false} />
                  <CompareMark yes={false} />
                  <CompareMark yes={false} />
                  <CompareMark yes={false} />
                </tr>
                <tr>
                  <th scope="row">Live coaching mid-call</th>
                  <CompareMark us yes />
                  <CompareMark yes={false} />
                  <CompareMark yes={false} />
                  <CompareMark yes={false} />
                  <CompareMark yes={false} />
                </tr>
                <tr>
                  <th scope="row">Cloud Ask / search</th>
                  <td className="is-us">Pro</td>
                  <CompareMark yes />
                  <td>Cloud chat</td>
                  <td>Cloud chat</td>
                  <td>Cloud chat</td>
                </tr>
                <tr>
                  <th scope="row">Automations</th>
                  <td className="is-us">Pro</td>
                  <CompareMark yes />
                  <CompareMark yes={false} />
                  <td>Yes</td>
                  <td>Yes</td>
                </tr>
                <tr>
                  <th scope="row">How you pay</th>
                  <td className="is-us">Free · $35 once · Pro</td>
                  <td>Subscription</td>
                  <td>Subscription</td>
                  <td>Subscription</td>
                  <td>Subscription</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <section className="lp-section lp-pricing lp-reveal" id="pricing" aria-labelledby="pricing-title">
          <Kicker>Pricing</Kicker>
          <h2 id="pricing-title">Local free. Unlock once. Pro when you need the account.</h2>
          <p className="lp-lede">
            Local notes need no account. Unlock is one-time coaching on this PC. Pro is sync, bot, and automations.
          </p>
          <div className="lp-plans">
            {plans.map((plan) => (
              <article key={plan.id} className={plan.featured ? 'lp-plan featured' : 'lp-plan'}>
                {plan.recommend ? <p className="lp-recommend">{plan.recommend}</p> : null}
                <h3>{plan.name}</h3>
                <p className="lp-price">
                  {plan.price}
                  <small>{plan.cadence}</small>
                </p>
                <p className="lp-plan-blurb">{plan.blurb}</p>
                <ul>
                  {plan.items.map((item) => (
                    <li key={item}>
                      <Check />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
                <button
                  type="button"
                  className="lp-btn lp-btn-primary"
                  onClick={() => {
                    if (plan.buy) {
                      const target = plan.checkoutPlan ? buyUrl(plan.checkoutPlan) : BUY_URL
                      window.open(target, '_blank', 'noopener,noreferrer')
                      return
                    }
                    onOpenApp('list')
                  }}
                >
                  {plan.cta}
                </button>
              </article>
            ))}
          </div>
        </section>

        <section className="lp-section lp-reveal" id="faq" aria-labelledby="faq-title">
          <Kicker>FAQ</Kicker>
          <h2 id="faq-title">Common questions</h2>
          <div className="lp-faq">
            {faqs.map((item, index) => {
              const open = openFaq === index
              return (
                <div key={item.q} className={open ? 'lp-faq-item is-open' : 'lp-faq-item'}>
                  <button
                    type="button"
                    aria-expanded={open}
                    onClick={() => setOpenFaq(open ? null : index)}
                  >
                    <span>{item.q}</span>
                    <span className="lp-faq-icon" aria-hidden="true">
                      {open ? '−' : '+'}
                    </span>
                  </button>
                  {open ? <p>{item.a}</p> : null}
                </div>
              )
            })}
          </div>
        </section>

        <section className="lp-closing lp-reveal" aria-labelledby="closing-title">
          <h2 id="closing-title">Be in the conversation, not in your notes.</h2>
          <p>Open annotated on Windows, or download the installer and start a seven-day Unlock trial.</p>
          <div className="lp-hero-actions">
            <button type="button" className="lp-btn lp-btn-primary" onClick={() => onOpenApp('list')}>
              Open the app
            </button>
            <a className="lp-btn lp-btn-secondary" href={WINDOWS_INSTALLER_URL}>
              Download for Windows
            </a>
          </div>
        </section>
      </main>

      <footer className="lp-footer">
        <div className="lp-footer-grid">
          <div>
            <p className="lp-footer-brand">
              <LogoMark />
              annotated
            </p>
            <p>AI meeting notes for Windows and the cloud. Local free. Pro optional.</p>
          </div>
          <div>
            <h3>Product</h3>
            <button type="button" onClick={() => go('product')}>
              Features
            </button>
            <button type="button" onClick={() => go('toolkit')}>
              Tools
            </button>
            <button type="button" onClick={() => go('pricing')}>
              Pricing
            </button>
            <button type="button" onClick={() => onOpenApp('list')}>
              Open the app
            </button>
          </div>
          <div>
            <h3>Privacy</h3>
            <button type="button" onClick={() => setInfo({ kind: 'legal', doc: 'privacy' })}>
              Privacy policy
            </button>
            <button type="button" onClick={() => setInfo({ kind: 'legal', doc: 'terms' })}>
              Terms of service
            </button>
            <button type="button" onClick={() => setInfo({ kind: 'note', id: 'data' })}>
              Local when you want it
            </button>
          </div>
          <div>
            <h3>Support</h3>
            <a href="/account">Your licenses</a>
            <button type="button" onClick={() => setInfo({ kind: 'note', id: 'support' })}>
              Get support
            </button>
            <button type="button" onClick={() => setInfo({ kind: 'note', id: 'bug' })}>
              Report a bug
            </button>
          </div>
        </div>
        <div className="lp-footer-base">
          <p>© 2026 annotated · annotated.click</p>
          <p>Windows-first · Local free · Pro optional</p>
        </div>
      </footer>

      {info ? <InfoDialog sheet={info} onClose={() => setInfo(null)} /> : null}
    </div>
  )
}
