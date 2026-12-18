# Circleback parity plan (1B + 2A)

**Status:** **Adopted** into canonical product docs — see [`PLAN.md`](./PLAN.md) for positioning, modes, monetization, and locked stack decisions. This file remains the detailed multi-phase roadmap (bot, sync, automations, mobile).

**Locked decisions**

| Decision | Choice |
| --- | --- |
| Parity target | **1B** — full Circleback-class product (accounts, cloud sync, automations, CRM/workflow, mobile, imports) |
| Bot model | **2A** — cloud-hosted meeting bot that joins Zoom / Meet / Teams / Webex as a participant |
| Local path | Keep **Local** mode (no bot, on-device capture) as the free / privacy tier; cloud features require an annotated account |
| Bot media layer | **Recall.ai** (Meeting BaaS) for join + media; annotated owns calendar orchestration, transcripts, notes, storage, and automations |
| Cloud backend | Extend existing **Supabase** (Auth already used for buy/account) + Edge Functions; Postgres as cloud of record |
| Desktop | Stay on **Electron + Rust** ([`PLAN.md`](./PLAN.md)); do not rebuild shell for this pivot |
| Monetization | Move bot/sync/automations to **subscription**; keep one-time Unlock for desktop coaching/export |

This is a multi-quarter pivot: Circleback’s “company brain” needs accounts, always-on infra, and connector surface that the local-first v1 shipped first without.

---

## 1. Product framing after the pivot

**annotated** becomes: AI meeting notes, live coaching, automations, and searchable company memory — with a privacy-first Local path and an optional cloud bot.

| Mode | Capture | Where data lives | Account |
| --- | --- | --- | --- |
| **Local** (default today) | WASAPI / no bot | SQLite on PC | Not required |
| **Cloud + Bot** (parity path) | Recall bot and/or desktop | Supabase + local cache | Required |
| **Hybrid** | User picks per meeting: bot, desktop, or both | Sync when signed in | Required for sync |

**Differentiation to keep (do not dilute):** live coaching overlay, local-by-default option, one-time coaching unlock, Windows-native capture quality.

**Circleback capabilities to match (in order):** bot join, cloud notes + Ask, calendar auto-join, automations into Slack/Notion/CRM, screen content in notes, import from other notetakers, mobile record/view, org/shared library.

---

## 2. Target architecture

```mermaid
flowchart TB
  subgraph clients [Clients]
    Desktop[Electron desktop]
    Mobile[iOS_Android apps]
    Web[annotated.click web]
  end

  subgraph annotatedCloud [annotated cloud - Supabase]
    Auth[Supabase Auth]
    Api[Edge Functions API]
    Db[(Postgres meetings notes actions)]
    Jobs[Bot and automation workers]
  end

  subgraph recall [Recall.ai]
    Bot[Meeting bot]
    Media[Audio video streams]
  end

  Cal[Google_Outlook Calendar] --> Api
  Api --> Bot
  Bot --> Media
  Media --> Jobs
  Jobs --> Db
  Jobs --> Connectors[Slack Notion Linear HubSpot]
  Desktop --> Api
  Mobile --> Api
  Web --> Api
  Desktop --> LocalDb[(SQLite cache)]
  Api --> Auth
```

### Data model (cloud)

New Postgres tables (names indicative; migrate under `supabase/migrations/`):

- `profiles` — user prefs, plan, retention
- `workspaces` / `workspace_members` — personal workspace first; team later
- `meetings` — title, platform, start/end, source (`bot` \| `desktop` \| `import`), recall_id
- `transcripts` / `utterances` — speaker, t0, t1, text
- `notes` — summary, takeaways, markdown
- `action_items` — text, owner, due, status, external_ids
- `recordings` — storage paths (Supabase Storage or R2), retention policy
- `integrations` — OAuth tokens (encrypted), connector type
- `automation_rules` — trigger, conditions, actions
- `automation_runs` — delivery log
- `calendar_connections` — Google/Outlook for auto-join
- `bot_join_policies` — which events get a bot (all / external only / title rules)

Desktop SQLite becomes a **sync cache** when signed in (same meeting ids), not a second source of truth.

### API surface

Extend the existing Netlify → Supabase `billing` pattern ([`docs/BILLING.md`](./BILLING.md)) with a new `meetings` (or `api`) Edge Function:

- `POST /meetings/bot/schedule` — create Recall bot from calendar event or ad-hoc URL
- `POST /meetings/bot/webhook` — Recall status / media ready
- `GET/POST /meetings`, notes, actions, Ask
- `POST /integrations/:provider/oauth/*`
- `POST /automations/test` and run pipeline on `meeting.ready`
- Sync endpoints for desktop: pull/push with cursor + conflict policy (last-write-wins on notes; append-only utterances)

---

## 3. Phased roadmap

### Phase 0 — Foundations (2–3 weeks)

**Goal:** Make cloud identity and schema real without shipping bot yet.

- Adopt this doc into [`PLAN.md`](./PLAN.md): remove “no meeting bot” / “no multi-user sync” non-goals; restate Local vs Cloud.
- Expand Supabase Auth from buy/account into **desktop sign-in** (same magic link / session).
- Ship migrations for meetings/notes/actions/workspaces.
- Desktop: signed-in sync stub (upload a finished local meeting; list cloud meetings).
- Pricing sketch on Buy page: **Local free**, **Pro subscription** (bot + sync + automations), **Unlock** one-time (coaching + markdown) — wire catalog later in Phase 2.
- Privacy copy: when bot joins, when audio hits Recall/annotated cloud, retention controls.

**Exit:** A signed-in user can upload one desktop-captured meeting to Postgres and see it on `/account` or an in-app Cloud library.

### Phase 1 — Cloud notes + Ask (3–4 weeks)

**Goal:** Circleback-class post-call experience for synced meetings.

**This track:** on `meeting.ready`, the meetings function writes summary, takeaways, and action items (desktop writer prompt; hosted key, org BYOK, or an extractive fallback). `POST /api/meetings/ask` searches Postgres FTS and returns citations. Desktop Ask uses that API for uploaded meetings and the local writer otherwise. `/meetings/:id` is a signed-in read-only viewer. Public share tokens are still a follow-up. See [`MEETINGS_API.md`](./MEETINGS_API.md).

- Server-side note generation pipeline (reuse writer prompts; run on Edge or a small worker with BYOK org key / annotated-hosted model).
- Cross-meeting FTS in Postgres + Ask API with citations.
- Web meeting viewer (read-only) on annotated.click for share links (replaces deferred encrypted-links idea with real hosting).
- Desktop: Cloud library UI; hybrid toggle “save to cloud”.
- Retention settings (30/90/unlimited) and delete-everywhere.

**Exit:** Ask over all cloud meetings; shareable link to a note.

### Phase 2 — Cloud meeting bot (6–8 weeks) — **core 2A deliverable**

**Goal:** Bot joins calls without the desktop app running.

1. **Recall.ai integration**
   - Create bot with meeting URL + metadata (`workspace_id`, `meeting_id`).
   - Webhooks: joining, in_call, done, fatal.
   - Pull audio (and video when needed) into Storage; run STT (annotated cloud speech provider or Recall transcript → normalize into `utterances`).
2. **Calendar auto-join**
   - Reuse Google Calendar OAuth ([`docs/CALENDAR.md`](./CALENDAR.md)); add Outlook.
   - Worker: poll/webhook calendar → apply `bot_join_policies` → schedule Recall bots (lead time ~2 min).
   - UI: per-event “Bot joins” / “Desktop only” / “Skip”.
3. **Ad-hoc join**
   - Paste Zoom/Meet/Teams link in desktop or web → schedule bot now.
4. **Desktop coexistence**
   - If desktop is capturing the same event, prefer one primary transcript; store `source` and avoid duplicate action items (dedupe by calendar event id).
5. **Billing**
   - Pro subscription via Dodo (or existing billing function) with metered bot-minutes soft cap; enforce plan on `bot/schedule`.

**Exit:** User connects Google Calendar, bot auto-joins next Meet/Zoom, notes + actions appear in cloud and sync to desktop.

**Risks:** Recall cost, Zoom waiting-room/auth, Meet bot approval UX, Teams lobby. Mitigate with clear “admit the bot” UX and status emails/Slack nags later.

### Phase 3 — Automations + top integrations (6–8 weeks)

**Goal:** “Stay connected across your apps.”

**Native connectors (build order):**

1. Slack — post summary + actions to channel/DM  
2. Notion — append to database or page  
3. Linear — create issues from actions  
4. HubSpot — log meeting / note on contact (email match)  
5. Webhooks + Zapier/Make — escape hatch for everything else  

**Automation engine**

- Triggers: `meeting.ready`, `action_item.created`
- Actions: connector calls above; optional digest
- Rules stored in `automation_rules`; runs audited in `automation_runs`
- MCP: local stdio ([`docs/MCP.md`](./MCP.md)) plus hosted MCP at `https://annotated.click/mcp-hosted/message` for Claude, ChatGPT, Muse, and any other client ([`docs/INTEGRATIONS.md`](./INTEGRATIONS.md))

**Exit:** One-click Slack + Notion pipelines on every bot meeting.

### Phase 4 — Screen-into-notes + imports (4–6 weeks)

**Goal:** Close remaining capture/content gaps.

- Bot video: sample screen-share frames → vision/OCR → attach “slides/docs mentioned” section into notes (Ask-indexable).
- Desktop: optional recording of display alongside WASAPI (already directionally in Circleback FAQ); feed same vision path when cloud sync is on.
- Importers: Fathom, Fireflies, Granola, Read AI (export ZIP/JSON/markdown) → `source=import` meetings. JSON, ZIP, and notes markdown land through `POST /api/imports/:provider` (see [`IMPORTS.md`](./IMPORTS.md)).
- Hosted MCP: signed session or OAuth authorization code so Claude/ChatGPT can read those cloud meetings (`/mcp-hosted`). Local stdio MCP stays the on-PC path.
- Public API + CLI for power users (Circleback parity checkbox). See [`docs/PUBLIC_API.md`](PUBLIC_API.md), [`docs/CLI.md`](CLI.md), [`docs/ZAPIER.md`](ZAPIER.md), and [`docs/MAKE.md`](MAKE.md).

**Exit:** Imported history searchable; at least one screen artifact cited in a note.

### Phase 5 — Mobile (8–10 weeks)

**Goal:** Record and review away from the Windows desk.

- React Native (or Expo) apps: auth, upcoming meetings, bot toggle, in-person record, library, Ask.
- In-person: phone mic → upload → same note pipeline.
- Push: “notes ready”, “bot waiting in lobby”.

**Exit:** iOS + Android TestFlight/Play internal tracks; bot schedule from phone.

### Phase 6 — Company brain / org (ongoing)

**Goal:** Team parity without boiling the ocean on day one.

- Workspaces: invite members, shared library, shared bots, seat-based Pro.
- Permissions: private vs workspace meetings.
- Admin: retention, allowed connectors, SSO later.
- Team dashboards deferred until shared library usage is real.

**Exit:** Two-seat workspace sharing one bot policy and Notion automation.

---

## 4. What changes in the current codebase

| Area | Today | After adoption |
| --- | --- | --- |
| [`docs/PLAN.md`](./PLAN.md) | Bot + sync are non-goals; $35 one-time | Bot + sync in scope; subscription + Unlock |
| [`supabase/functions/billing`](../supabase/functions/billing) | Checkout + licenses | + Pro subscription, bot entitlements |
| Desktop Electron | Local SQLite only | Auth session, sync client, bot controls |
| [`docs/CALENDAR.md`](./CALENDAR.md) | Prep context | Auto-join source of truth |
| Landing / Buy | Local vs Unlock | Local / Pro / Unlock comparison vs Circleback |
| MCP | Local stdio only | + hosted cloud MCP |

---

## 5. Explicit non-goals (still)

- Replacing Recall with a fully self-hosted WebRTC bot farm in v1 of Phase 2 (revisit only for margin/compliance).
- Training models on customer data.
- Abandoning Local WASAPI capture (bot is additive).
- Microsoft Store distribution.
- Porting competitor code (clean-room only).

---

## 6. Success metrics

| Phase | Metric |
| --- | --- |
| 0–1 | % signed-in users with ≥1 cloud meeting |
| 2 | Bot join success rate; notes ready &lt; 5 min after call end |
| 3 | % Pro users with ≥1 automation delivery / week |
| 4 | Import conversion; Ask queries citing screen artifacts |
| 5 | Mobile WAU / desktop WAU |
| 6 | Seats per workspace |

---

## 7. Suggested immediate next steps

1. Product: approve this doc → patch [`PLAN.md`](./PLAN.md) locked decisions and non-goals.
2. Infra: Recall.ai account + sandbox; Supabase migrations for meetings schema.
3. Billing: draft Pro SKU in Dodo + entitlement checks beside license keys.
4. Eng spike (1 week): schedule Recall bot from a Meet link → webhook → store transcript row → show in desktop Cloud list.
5. Only after the spike: commit to Phase 2 calendar auto-join build.