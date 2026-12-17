# annotated mobile (Phase 5)

Expo **managed workflow** TypeScript app: sign in, upcoming meetings with a per-event bot toggle, cloud library, and meeting detail. In-person microphone capture is still a follow-up.

## Requirements

- Node 20+ or Bun
- [Expo Go](https://expo.dev/go) on a device, or Android Studio / Xcode simulators for `expo run:*` later

## Install and run

From `apps/mobile`:

```bash
# bun
bun install
bun run start

# npm
npm install
npm run start
```

Then press `i` / `a` / `w` in the Expo CLI for iOS simulator, Android emulator, or web.

From the repo root, the same scripts work if you `cd apps/mobile` first. This package is not a workspace of the Electron app.

Typecheck and unit tests (no Metro):

```bash
bun run typecheck
bun test src
```

## Environment

Create `apps/mobile/.env` (gitignored). The Supabase URL defaults to the annotated project. The anon key is the same public key as `VITE_SUPABASE_ANON_KEY` on the website. It is required to exchange a magic-link `token_hash` or a 6-digit code for a session.

```env
EXPO_PUBLIC_SUPABASE_URL=https://nnanwekmhkxcwxrbhtld.supabase.co
EXPO_PUBLIC_SUPABASE_ANON_KEY=your-anon-key
```

Restart Metro after changing `.env`.

## Sign in

1. Enter the email you use on [annotated.click](https://annotated.click).
2. **Email me a sign-in link** calls `POST /api/auth/magic-link` (the same branded mail as the website). The link opens `https://annotated.click/account?token_hash=…`.
3. Paste that link into the app, or enter a 6-digit code from **Email me a code instead**.
4. The app calls Supabase `POST /auth/v1/verify`, stores the session in SecureStore (localStorage on web), and opens Upcoming.

A link that already contains `access_token` signs you in without the anon key. Billing only allows `http`/`https` redirects, so the emailed link does not open the app by itself. If a link is opened as `annotated://…` with the same query, the app consumes it.

## API client

Authenticated calls go through `src/api/client.ts`:

- **Origin:** `https://annotated.click`
- **Auth:** `Authorization: Bearer <access_token>`
- **Anon key:** `apikey` header when `EXPO_PUBLIC_SUPABASE_ANON_KEY` is set

| Method | Path | Screen |
| --- | --- | --- |
| `POST` | `/api/auth/magic-link` | Sign in |
| `GET` | `/api/account` | Settings |
| `GET` | `/api/calendar-bot/upcoming` | Upcoming (signed-in connections) |
| `GET` | `/api/meetings` | Library, plus live/soon cloud rows on Upcoming |
| `GET` | `/api/meetings/:id` | Meeting detail |
| `POST` | `/api/bot/schedule` | Bot toggle on an upcoming event |

`netlify.toml` proxies `/api/meetings` and `/api/calendar-bot` to the Supabase edge functions. A bot that is already scheduled cannot be cancelled: the bot API only exposes schedule.

## Screens

- **Sign in** — magic link and email code, then verify
- **Upcoming** — calendar events for the signed-in account, with a bot switch per event that has a Meet, Zoom, or Teams link. Scheduling needs an active Pro subscription.
- **Library** — cloud meetings list
- **Meeting detail** — summary, takeaways, action items, transcript
- **Settings** — email, sign out, open `https://annotated.click/account`

## Still a follow-up

**Record in person** stays marked **Follow-up** on the meeting and in Settings. On-device microphone capture and upload are not in this managed Expo build.

An empty Upcoming list is expected when Google event listing is still a server stub (`source: "stub"`) or when no calendar is connected. Connect Google Calendar from the web account, then pull to refresh.

## Project layout

```
apps/mobile/
  App.tsx
  src/api/             # client, auth, meetings, calendar, bot
  src/auth/            # session + magic-link parser
  src/screens/         # Sign in, Upcoming, Library, Meeting detail, Settings
  src/navigation/      # stack + tabs
```

## Relationship to desktop

The Windows app stays local-first. Mobile reads the cloud meetings API and the calendar-bot API when you are signed in. It does not replace on-PC SQLite or loopback capture.
