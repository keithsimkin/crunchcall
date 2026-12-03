# Desktop cloud sync (Phase 0)

Phase 0 wires **sign-in** and a stub **upload** from the Windows app. Meetings still live on this PC; upload only runs when you choose it.

## Sign-in

1. Open **Settings → Cloud**.
2. Enter the email you use on [annotated.click](https://annotated.click).
3. Choose **Email me a sign-in link** and keep annotated open.
4. Open the link from your inbox. The browser lands on `http://127.0.0.1:<port>/callback`, saves tokens to annotated, and shows a short confirmation.
5. Settings shows **Signed in** with your email.

Sessions are stored in the Electron main process under `%AppData%/annotated/site-auth.json`. When DPAPI is available, Electron `safeStorage` encrypts the file; otherwise the UI notes that the session is stored locally.

### Supabase redirect URL

Add this pattern to **Supabase Auth → URL configuration → Redirect URLs** (wildcards are fine):

`http://127.0.0.1:*/*`

The desktop build needs `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` at build time (same as the marketing site). For local desktop dev, put them in `.env` so Vite and Electron both see them.

## Upload last meeting

With a signed-in session, **Upload last meeting** loads the newest finished meeting from the desk (meeting, notes, utterances) and `POST`s JSON to:

`https://annotated.click/api/meetings/sync/upload`

with `Authorization: Bearer <access_token>`.

Payload shape is documented in [CIRCLEBACK_PARITY.md](./CIRCLEBACK_PARITY.md).

Until that route is deployed on annotated.click, Netlify returns **404** and the app shows:

> Cloud upload is not available yet — the server returned 404 for /api/meetings/sync/upload.

There is no fake “success” offline path.

## Test checklist

| Step | Expected |
|------|----------|
| Settings → Cloud without Supabase env | Alert: not configured |
| Magic link with env set | Email sent; after link, signed-in email shown |
| Upload while signed out | “Sign in first” |
| Upload with no finished meetings | “No finished meeting on this PC yet” |
| Upload with API missing | Clear 404 message |