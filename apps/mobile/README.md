# annotated mobile (Phase 5 scaffold)

Expo **managed workflow** TypeScript app for upcoming cloud-synced meetings. This package is a UI and API shell only — no native recording modules, no eject, no bot runtime.

## Requirements

- Node 20+ or Bun
- [Expo Go](https://expo.dev/go) on a device, or Android Studio / Xcode simulators for `expo run:*` later

## Install and run

From this directory:

```bash
# bun
bun install
bun run start

# npm
npm install
npm run start
```

Then press `i` / `a` / `w` in the Expo CLI for iOS simulator, Android emulator, or web.

Typecheck only (no Metro):

```bash
bun run typecheck
# or: npm run typecheck
```

## Environment

Magic-link email uses the same Supabase OTP flow as the web app. Create `.env` (gitignored) when you want to send links from the device:

```env
EXPO_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
EXPO_PUBLIC_SUPABASE_ANON_KEY=your-anon-key
```

Until deep links land, sign-in also supports pasting an `access_token` from the magic-link landing page (dev path on **Sign in**).

## API client

All authenticated calls go through `src/api/client.ts`:

- **Origin:** `https://annotated.click`
- **Auth:** `Authorization: Bearer <access_token>` from `expo-secure-store` (`src/auth/session.ts`)

Planned cloud meetings endpoints (not deployed yet — lists return empty until the backend ships):

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/meetings` | Library list |
| `GET` | `/api/meetings/:id` | Meeting detail |
| `GET` | `/api/meetings/upcoming` | Calendar / upcoming row |

Account (live today via Netlify proxy):

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/account` | Signed-in email / license metadata |

See `netlify.toml` at the repo root for how `/api/*` proxies to Supabase edge functions.

## Screens

- **Sign in** — magic-link instructions + dev token paste
- **Upcoming** — cloud calendar meetings (empty until API)
- **Library** — synced meeting list
- **Meeting detail** — summary stub + recording actions
- **Settings** — account + recording prefs

## TODO stubs (by design)

These buttons show **Coming soon** and must stay non-functional in this scaffold:

- **Meeting bot** — join calls with an annotated bot (needs cloud bot API + likely custom native modules later)
- **In-person record** — on-device capture (needs native audio; **out of scope** for managed Expo in this phase)

Do not add recording packages (`expo-av` capture pipelines, bare workflow, or prebuild native modules) until product signs off on architecture.

## Project layout

```
apps/mobile/
  App.tsx              # Root
  src/api/             # client.ts, auth.ts, meetings.ts
  src/auth/session.ts  # SecureStore session
  src/screens/         # Sign in, Upcoming, Library, Meeting detail, Settings
  src/navigation/      # React Navigation stack + tabs
```

## Relationship to desktop

The Windows Electron app stays local-first. Mobile reads the **cloud meetings API** when available; it does not replace on-PC SQLite or loopback capture.