import { useEffect, useId, useState, type CSSProperties, type ReactNode } from 'react'
import { WINDOWS_INSTALLER_URL } from './download'
import { DownloadIcon, LogoMark } from './icons'
import { BUY_URL } from './useLicense'
import { legalCopy, SUPPORT_EMAIL, type LegalKind } from './legalCopy'
import { LandingProductDemo } from './LandingProductDemo'
import { buyUrl, PRICING_TIERS, type CheckoutPlanId } from './unlockPlans'
import './LandingPage.css'

const mcpDataLeaves = [
  { id: 'meetings', label: 'Meetings', hint: 'list & search', x: 14, y: 18 },
  { id: 'summaries', label: 'Summaries', hint: 'read notes', x: 8, y: 48 },
  { id: 'actions', label: 'Next steps', hint: 'owners & dates', x: 14, y: 78 },
] as const

const mcpToolLeaves = [
  { id: 'claude', name: 'Claude', src: '/logos/claude.svg', x: 86, y: 14 },
  { id: 'cursor', name: 'Cursor', src: '/logos/cursor.svg', x: 92, y: 38 },
  { id: 'chatgpt', name: 'ChatGPT', src: '/logos/chatgpt.svg', x: 92, y: 62 },
  { id: 'gemini', name: 'Gemini', src: '/logos/gemini.svg', x: 86, y: 86 },
] as const

const mcpBranches = [
  { id: 'to-meetings', d: 'M450 240 C340 230 250 150 145 95' },
  { id: 'to-summaries', d: 'M450 240 C320 240 200 240 95 240' },
  { id: 'to-actions', d: 'M450 240 C340 250 250 330 145 385' },
  { id: 'to-claude', d: 'M450 240 C560 200 680 130 770 80' },
  { id: 'to-cursor', d: 'M450 240 C580 220 700 195 820 185' },
  { id: 'to-chatgpt', d: 'M450 240 C580 260 700 285 820 295' },
  { id: 'to-gemini', d: 'M450 240 C560 280 680 350 770 400' },
] as const

function ConnectTree() {
  return (
    <figure
      className="lp-mcp-tree"
      aria-label="MCP connects annotated notes to Claude, Cursor, ChatGPT, and Gemini"
    >
      <svg className="lp-mcp-branches" viewBox="0 0 900 480" aria-hidden="true">
        {mcpBranches.map((branch, index) => (
          <path
            key={branch.id}
            className="lp-mcp-branch"
            d={branch.d}
            style={{ '--lp-branch-i': String(index) } as CSSProperties}
          />
        ))}
      </svg>

      <div className="lp-mcp-hub">
        <span className="lp-mcp-hub-mark">
          <LogoMark size={28} />
        </span>
        <span className="lp-mcp-hub-copy">
          <strong>MCP</strong>
          <small>Local or hosted</small>
        </span>
      </div>

      {mcpDataLeaves.map((leaf, index) => (
        <div
          key={leaf.id}
          className="lp-mcp-leaf is-data"
          style={
            {
              left: `${leaf.x}%`,
              top: `${leaf.y}%`,
              '--lp-leaf-i': String(index),
            } as CSSProperties
          }
        >
          <span className="lp-mcp-leaf-dot" aria-hidden="true" />
          <span className="lp-mcp-leaf-copy">
            <strong>{leaf.label}</strong>
            <small>{leaf.hint}</small>
          </span>
        </div>
      ))}

      {mcpToolLeaves.map((leaf, index) => (
        <div
          key={leaf.id}
          className="lp-mcp-leaf is-tool"
          style={
            {
              left: `${leaf.x}%`,
              top: `${leaf.y}%`,
              '--lp-leaf-i': String(index + mcpDataLeaves.length),
            } as CSSProperties
          }
        >
          <span className="lp-mcp-leaf-tile">
            <img src={leaf.src} alt="" />
          </span>
          <span className="lp-mcp-leaf-copy">
            <strong>{leaf.name}</strong>
            <small>MCP client</small>
          </span>
        </div>
      ))}
    </figure>
  )
}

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

type Brand = {
  id: string
  name: string
  src: string
  wide?: boolean
}

const callPlatforms: Brand[] = [
  { id: 'zoom', name: 'Zoom', src: '/logos/zoom.svg', wide: true },
  { id: 'meet', name: 'Google Meet', src: '/logos/meet.svg' },
  { id: 'teams', name: 'Microsoft Teams', src: '/logos/teams.svg' },
  { id: 'slack', name: 'Slack', src: '/logos/slack.svg' },
  { id: 'webex', name: 'Webex', src: '/logos/webex.svg' },
]

function Kicker({ children }: { children: ReactNode }) {
  return (
    <p className="lp-kicker">
      <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
        <path
          d="M7 1.1c.35 1.9 1 3 2.6 3.6C8 5.3 7.35 6.4 7 8.3 6.65 6.4 6 5.3 4.4 4.7 6 4.1 6.65 3 7 1.1Z"
          fill="currentColor"
        />
        <path
          d="M11.1 7.2c.2 1.05.55 1.6 1.4 1.9-.85.3-1.2.85-1.4 1.9-.2-1.05-.55-1.6-1.4-1.9.85-.3 1.2-.85 1.4-1.9Z"
          fill="currentColor"
        />
      </svg>
      {children}
    </p>
  )
}

function BrandHead({ name, src, us }: { name: string; src?: string; us?: boolean }) {
  return (
    <th scope="col" className={us ? 'is-us' : undefined}>
      <span className="lp-compare-name">
        <span className={src ? 'lp-compare-logo' : 'lp-compare-logo is-mark'}>
          {src ? <img src={src} alt="" className={src.endsWith('.png') ? 'is-fill' : undefined} /> : <LogoMark size={40} />}
        </span>
        {name}
      </span>
    </th>
  )
}

function Check() {
  return (
    <svg className="lp-check" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
      <circle cx="8" cy="8" r="7" fill="none" stroke="currentColor" strokeWidth="1.2" />
      <path d="M4.8 8.2 7 10.3l4.2-4.6" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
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
    id: 'automations',
    title: 'Automations',
    body: 'Push summaries and next steps into Slack, Notion, Linear, HubSpot, or a webhook.',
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
    id: 'skills',
    title: 'Ask skills',
    body: 'Tag people, projects, skills, or meetings in Ask so answers stay tight to the work that matters.',
  },
]

function InfoDialog({
  sheet,
  onClose,
}: {
  sheet: InfoSheet
  onClose: () => void
}) {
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
  const [arrived, setArrived] = useState<string | null>(null)
  const [info, setInfo] = useState<InfoSheet | null>(null)

  useEffect(() => {
    const body = document.body
    const prevBg = body.style.backgroundColor
    body.style.backgroundColor = '#f5f5f3'
    return () => {
      body.style.backgroundColor = prevBg
    }
  }, [])

  useEffect(() => {
    const id = window.location.hash.replace('#', '')
    if (!id || id === 'top') return
    const target = document.getElementById(id)
    if (!target) return
    const nav = document.querySelector<HTMLElement>('.lp-navwrap')
    const clearance = (nav?.getBoundingClientRect().height ?? 80) + 20
    const top = Math.max(0, window.scrollY + target.getBoundingClientRect().top - clearance)
    window.scrollTo({ top, behavior: 'auto' })
  }, [])

  useEffect(() => {
    if (!arrived) return
    const timer = window.setTimeout(() => setArrived(null), 1800)
    return () => window.clearTimeout(timer)
  }, [arrived])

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
      { threshold: 0.1, rootMargin: '0px 0px -30px 0px' },
    )
    nodes.forEach((node) => observer.observe(node))
    const fallback = window.setTimeout(() => {
      nodes.forEach((node) => node.classList.add('is-visible'))
    }, 2500)
    return () => {
      window.clearTimeout(fallback)
      observer.disconnect()
    }
  }, [])

  function go(id: string) {
    setMenuOpen(false)
    const target = document.getElementById(id)
    if (!target) return
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const behavior: ScrollBehavior = reduce ? 'auto' : 'smooth'
    const nav = document.querySelector<HTMLElement>('.lp-navwrap')
    const clearance = (nav?.getBoundingClientRect().height ?? 80) + 20
    const top = Math.max(0, window.scrollY + target.getBoundingClientRect().top - clearance)
    const pageScrolls = document.documentElement.scrollHeight > window.innerHeight + 2
    if (pageScrolls) window.scrollTo({ top, behavior })
    else target.scrollIntoView({ behavior, block: 'start' })
    if (id === 'coaching' || id === 'notes' || id === 'ask' || id === 'product') {
      setArrived(null)
      window.requestAnimationFrame(() => setArrived(id))
    }
  }

  return (
    <div className="landing">
      <div className="lp-drag" aria-hidden="true" />
      <div className="lp-navwrap">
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
            annotated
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
              href="#compare"
              onClick={(event) => {
                event.preventDefault()
                go('compare')
              }}
            >
              Compare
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
            <a className="lp-nav-cta lp-nav-cta-ghost" href={WINDOWS_INSTALLER_URL}>
              <DownloadIcon className="lp-nav-ico" />
              Download
            </a>
            <a className="lp-nav-cta" href="/account">
              Sign in
            </a>
          </div>
        </header>
      </div>

      <main>
        <section className="lp-hero" id="top">
          <div className="lp-narrow">
            <h1>
              Annotate every call.
              <br />
              Keep the notes.
              <br />
              Capture your way.
            </h1>
            <p>
              Meeting notes with live coaching, Ask, automations, and an optional cloud bot — or stay fully local on
              this PC with no account. Transcribe while you talk, land owners and next steps when you hang up, and
              search everything later.
            </p>
            <div className="lp-hero-actions">
              <button type="button" className="lp-btn lp-btn-dark" onClick={() => onOpenApp('list')}>
                Open the app
              </button>
              <a
                className="lp-btn lp-btn-ghost"
                href="#product"
                onClick={(event) => {
                  event.preventDefault()
                  go('product')
                }}
              >
                See the product
              </a>
            </div>
          </div>

          <div className="lp-scene">
            <img src="/landing/moss-hero.jpg" alt="" />
            <div className="lp-device-wrap">
              <figure className="lp-viewport">
                <LandingProductDemo
                  fallbackSrc="/landing/shot-hero.png?v=home"
                  fallbackAlt="annotated on Home, the meeting history on this PC, in a Windows window."
                />
                <figcaption className="lp-sr">
                  annotated on Home. Meeting history stays on this PC. The window has the Windows minimize, maximize,
                  and close buttons. Interactive product demo when the frame loads.
                </figcaption>
              </figure>
            </div>
          </div>
        </section>

        <section className="lp-platforms lp-reveal" aria-label="Call platforms">
          <p>Beside the calls you already take — desktop capture, or a Pro bot when you want one.</p>
          <ul className="lp-logo-row">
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

        <section className="lp-about lp-reveal" aria-labelledby="about-title">
          <Kicker>About</Kicker>
          <h2 id="about-title" className="lp-sr">
            About annotated
          </h2>
          <p>
            annotated is no longer only a local notepad. Local still runs on this PC with no account and no guest in
            the call. Pro adds a cloud library, an optional meeting bot, calendar auto-join, imports, automations, and
            Ask across synced history — while Unlock keeps one-time live coaching on Windows.
          </p>
          <div className="lp-stats">
            <article>
              <strong>2</strong>
              <span>Capture paths: desktop or bot</span>
            </article>
            <article>
              <strong>Local</strong>
              <span>Still free, still on this PC</span>
            </article>
            <article>
              <strong>Pro</strong>
              <span>Sync, bot, and workflow tools</span>
            </article>
          </div>
        </section>

        <section id="product" className="lp-reveal" aria-labelledby="product-title">
          <div className="lp-block">
            <Kicker>Capabilities</Kicker>
            <h2 id="product-title">Coaching in the call. Notes after. Cloud when you need it.</h2>
            <p className="lp-sub">
              Live cues while the call is still open. Notes and owners when it is over. Ask, sync, and workflow tools
              when the work leaves this PC.
            </p>
          </div>
          <div className="lp-feature-scene">
            <div className="lp-feature-grid lp-reveal lp-reveal-stagger">
              <article
                className={arrived === 'coaching' || arrived === 'product' ? 'lp-feature-card is-arrived' : 'lp-feature-card'}
                id="coaching"
              >
                <h3>Live coaching</h3>
                <p>
                  Quiet mid-call cues for a missing date, stacked questions, and talk ratio — while you can still do
                  something about it. Hidden from screen share.
                </p>
                <div className="lp-shot lp-shot-zoom">
                  <img
                    src="/landing/shot-coaching-focus.png?v=desk"
                    alt="Live call cues panel beside the transcript: mid-call coaching that stays off screen share."
                  />
                </div>
              </article>

              <article className={arrived === 'notes' || arrived === 'product' ? 'lp-feature-card is-arrived' : 'lp-feature-card'} id="notes">
                <h3>Notes that land</h3>
                <p>
                  Summary, owners, and due dates, searchable on this PC. Export Markdown when you want to share the
                  notes, not the whole transcript.
                </p>
                <div className="lp-shot lp-shot-zoom">
                  <img
                    src="/landing/shot-notes-focus.png?v=desk"
                    alt="Notes for Pricing review with Northwind: summary, takeaways, and next steps with owners and due dates."
                  />
                </div>
              </article>
            </div>

            <article
              className={
                arrived === 'ask' || arrived === 'product'
                  ? 'lp-feature-card lp-feature-ask is-arrived lp-reveal'
                  : 'lp-feature-card lp-feature-ask lp-reveal'
              }
              id="ask"
            >
              <div className="lp-ask-copy">
                <h3>Ask your notes</h3>
                <p>
                  The chat bar answers from meetings, notes, actions, and calendar — locally on this PC, or across
                  your synced Pro library. Tag a person, project, skill, or meeting when you want a tighter answer.
                </p>
                <ul className="lp-ask-points">
                  <li>Who owns the open next steps?</li>
                  <li>What did we decide on pricing?</li>
                  <li>What skills came up with this customer?</li>
                </ul>
              </div>
              <div className="lp-shot lp-shot-ask">
                <img
                  src="/landing/shot-ask.png?v=desk"
                  alt="Ask open in annotated: tag people, projects, skills, or meetings, then ask from notes on this PC."
                />
              </div>
            </article>
          </div>
        </section>

        <section className="lp-block lp-reveal" id="toolkit" aria-labelledby="toolkit-title">
          <Kicker>Tools & skills</Kicker>
          <h2 id="toolkit-title">The rest of the meeting stack, not just the notepad.</h2>
          <p className="lp-sub">
            Local keeps privacy simple. Pro layers on the Circleback-class tools teams expect — bot, sync,
            automations, imports, and Ask skills — without giving up live coaching on Windows.
          </p>
          <div className="lp-toolkit">
            {toolkit.map((item) => (
              <article key={item.id} className="lp-toolkit-card">
                <h3>{item.title}</h3>
                <p>{item.body}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="lp-block lp-reveal" id="connect" aria-labelledby="connect-title">
          <Kicker>Connect</Kicker>
          <h2 id="connect-title">Let Claude, Cursor, and ChatGPT read your notes.</h2>
          <p className="lp-sub">
            Local MCP serves notes on this PC. Hosted MCP does the same for your synced Pro library — search
            meetings, open summaries, and pull next steps from the tools you already use, without shipping audio.
          </p>
          <ConnectTree />
        </section>

        <section className="lp-block lp-reveal" id="compare" aria-labelledby="compare-title">
          <Kicker>Compare</Kicker>
          <h2 id="compare-title">Next to Circleback and the other notepads.</h2>
          <p className="lp-sub">
            Circleback is the cloud notetaker with bot, automations, and company search. annotated matches that lane
            on Pro, keeps a true Local path, and still ships live coaching Unlock on Windows.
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
                  <th scope="row">Automations (Slack, CRM…)</th>
                  <td className="is-us">Pro</td>
                  <CompareMark yes />
                  <CompareMark yes={false} />
                  <td>Yes</td>
                  <td>Yes</td>
                </tr>
                <tr>
                  <th scope="row">One-time Unlock option</th>
                  <CompareMark us yes />
                  <CompareMark yes={false} />
                  <CompareMark yes={false} />
                  <CompareMark yes={false} />
                  <CompareMark yes={false} />
                </tr>
                <tr>
                  <th scope="row">How you pay</th>
                  <td className="is-us">Free · $35 once · Pro sub</td>
                  <td>Subscription</td>
                  <td>Subscription</td>
                  <td>Subscription</td>
                  <td>Subscription</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p className="lp-compare-note">
            Circleback also offers desktop/mobile capture without a bot. Competitor plans and prices change. Fathom
            and similar tools usually join with a bot as well.
          </p>
        </section>

        <section className="lp-block lp-pricing lp-reveal" id="pricing" aria-labelledby="pricing-title">
          <Kicker>Pricing</Kicker>
          <h2 id="pricing-title">Local free. Unlock once. Pro when you need the account.</h2>
          <p className="lp-sub">
            Local notes need no account. Unlock is a one-time purchase for coaching and export on this PC (1–3 machine
            SKUs), with a seven-day trial in the app. Pro is the subscription for sync, meeting bot, automations, and
            cloud Ask.
          </p>
          <div className="lp-plans">
            {plans.map((plan) => (
              <article
                key={plan.id}
                className={[
                  'lp-plan',
                  plan.featured ? 'featured' : '',
                  plan.comingSoon ? 'coming-soon' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
              >
                <div className="lp-plan-head">
                  <div className="lp-recommend-slot">
                    {plan.recommend ? <p className="lp-recommend">{plan.recommend}</p> : null}
                  </div>
                  <h3>{plan.name}</h3>
                  <p className="lp-price">
                    {plan.price}
                    <small>{plan.cadence}</small>
                  </p>
                  <p className="lp-plan-blurb">{plan.blurb}</p>
                </div>
                <p className="lp-youget">You get</p>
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
                  className="lp-btn lp-plan-cta"
                  disabled={plan.comingSoon}
                  aria-disabled={plan.comingSoon || undefined}
                  onClick={() => {
                    if (plan.comingSoon) return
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
      </main>

      <footer className="lp-footer lp-reveal">
        <div className="lp-footer-inner">
          <div className="lp-footer-top">
            <div>
              <p className="lp-footer-brand">
                <LogoMark />
                annotated
              </p>
              <p>
                AI meeting notes for Windows and the cloud. Stay local with no account, or go Pro for bot, sync,
                automations, and Ask across your library.
              </p>
            </div>
            <div className="lp-footer-aside">
              <p className="lp-footer-kicker">Your choice</p>
              <p>Local on this PC, Unlock for live coaching, Pro when the notes need to leave the machine.</p>
            </div>
          </div>
          <div className="lp-footer-links">
            <div className="lp-footcol">
              <h3>Product</h3>
              <a
                href="#product"
                onClick={(event) => {
                  event.preventDefault()
                  go('product')
                }}
              >
                Coaching & notes
              </a>
              <a
                href="#ask"
                onClick={(event) => {
                  event.preventDefault()
                  go('ask')
                }}
              >
                Ask
              </a>
              <a
                href="#toolkit"
                onClick={(event) => {
                  event.preventDefault()
                  go('toolkit')
                }}
              >
                Tools & skills
              </a>
              <a
                href="#compare"
                onClick={(event) => {
                  event.preventDefault()
                  go('compare')
                }}
              >
                Compare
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
              <a
                href="#connect"
                onClick={(event) => {
                  event.preventDefault()
                  go('connect')
                }}
              >
                Connect
              </a>
              <button type="button" onClick={() => onOpenApp('list')}>
                Open the app
              </button>
            </div>
            <div className="lp-footcol">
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
              <button type="button" onClick={() => setInfo({ kind: 'note', id: 'nobot' })}>
                Bot optional
              </button>
            </div>
            <div className="lp-footcol">
              <h3>Support</h3>
              <a href="/account">Your licenses</a>
              <button type="button" onClick={() => setInfo({ kind: 'note', id: 'support' })}>
                Get support
              </button>
              <button type="button" onClick={() => setInfo({ kind: 'note', id: 'help' })}>
                Help center
              </button>
              <button type="button" onClick={() => setInfo({ kind: 'note', id: 'bug' })}>
                Report a bug
              </button>
              <button type="button" onClick={() => setInfo({ kind: 'note', id: 'feature' })}>
                Request a feature
              </button>
            </div>
          </div>
          <div className="lp-footer-base">
            <p>© 2026 annotated · annotated.click</p>
            <p>Windows-first · Local free · Pro optional</p>
          </div>
          <a className="lp-footer-badge" href="https://tinylaunch.com" target="_blank" rel="noopener">
            <img
              src="https://tinylaunch.com/tinylaunch_badge_launching_soon.svg"
              alt="TinyLaunch Badge"
              style={{ width: '202px', height: 'auto' }}
            />
          </a>
        </div>
      </footer>

      <section className="lp-wordmark" aria-label="annotated">
        <img src="/landing/moss-wordmark.jpg" alt="" />
        <strong>annotated</strong>
      </section>

      {info ? <InfoDialog sheet={info} onClose={() => setInfo(null)} /> : null}
    </div>
  )
}
