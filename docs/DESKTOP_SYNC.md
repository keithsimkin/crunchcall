# Desktop cloud sync (Phases 0–1)

The Windows app signs in with the same annotated.click account, uploads finished meetings to Postgres, and shows them in an in-app Cloud library next to the local Home list.

## Sign-in

1. Open **Settings → Cloud** (or Home → **Cloud** → **Open Cloud settings**).
2. Enter the email you use on [annotated.click](https://annotated.click).
3. Choose **Email me a sign-in link** and keep annotated open on this PC.
4. Open the link from your inbox **on this PC**. The mail is the same Resend magic link as `/account`. It lands on `http://127.0.0.1:<port>/callback?token_hash=…`. The app verifies that hash with Supabase Auth and shows a short confirmation.
5. Settings shows **Signed in** with your email.

Sessions are stored in the Electron main process under `%AppData%/annotated/site-auth.json`. When DPAPI is available, Electron `safeStorage` encrypts the file; otherwise the UI notes that the session is stored locally. Access tokens refresh with the saved refresh token.

### Supabase redirect URL

Add this pattern to **Supabase Auth → URL configuration → Redirect URLs** (wildcards are fine):

`http://127.0.0.1:*/*`

The desktop build needs `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` at build time (same project as the marketing site). For local desktop dev, put them in `.env` so Vite and Electron both see them. The sign-in email itself is sent by `POST https://annotated.click/api/auth/magic-link`.

## Save to cloud

Home and **Settings → Cloud** share a **Save to cloud** switch (off by default). When it is on and you are signed in, finishing a meeting uploads that meeting. **Upload last meeting** sends the newest finished meeting on this PC at any time.

The client `POST`s JSON to:

`https://annotated.click/api/meetings/sync/upload`

with `Authorization: Bearer <access_token>`. Netlify proxies that path to the `meetings` edge function, which writes Postgres. There is no fake success if the route is missing: a 404 stays a 404.

Payload shape is in [MEETINGS_API.md](./MEETINGS_API.md).

## Cloud library

On Home, **On this PC** is the local history. **Cloud** lists meetings from `GET /api/meetings` (newest update first) and opens a note from `GET /api/meetings/:id` (summary, takeaways, next steps, markdown, transcript).

## Conflict policy

- **Notes are last-write-wins.** Each upload carries `notes.updatedAt` (milliseconds). The server keeps the note whose timestamp is newer. An equal timestamp counts as a write, so the incoming note replaces the stored one. Action items are replaced only when the note wins, so they stay with that note.
- **Utterances are append-only.** A line is inserted when its desktop id is not already stored for that meeting. Re-uploading a line does not change or delete it. Lines that disappear locally stay in the cloud.

## Delete everywhere

The schema has no retention-window column (no 30/90/unlimited setting). Deleting a meeting removes the cloud row; notes, utterances, action items, and recordings cascade.

- Home delete, or **Delete everywhere** on a cloud note that has a desktop id, calls `POST /api/meetings/sync/delete` with `{ "clientId" }` and then deletes the local row.
- A cloud-only note uses `DELETE /api/meetings/:id`.
- A second delete for a client id that is already gone returns `{ "ok": true, "deleted": false }`.

A successful upload is remembered on this PC. The success line includes `https://annotated.click/meetings/<cloud uuid>` when the server returns an id.

## Cloud Ask

Ask in the desktop app calls `POST /api/meetings/ask` when Settings shows you signed in **and** the question is about a meeting you have uploaded (or the library, once at least one meeting is uploaded).

It stays on the local writer when:

- you are signed out
- nothing on this PC has been uploaded yet
- the open note was never uploaded
- you are on the live call or Dictate screen

The desktop does not send the on-device model key. Cloud answers use the hosted or org writer configured on the meetings function. Model and secret names are in [MEETINGS_API.md](./MEETINGS_API.md).

## Test checklist

| Step | Expected |
|------|----------|
| Settings → Cloud without Supabase env | Alert: not configured |
| Magic link with env set | Email from annotated.click; after the link, signed-in email shown |
| Open the link on another computer | Loopback page does not load; sign in again on this PC |
| Upload while signed out | “Sign in first” |
| Upload with no finished meetings | “No finished meeting on this PC yet” |
| Upload with the meetings API missing | Clear 404 message, not a fake success |
| Save to cloud on, then finish a meeting | It appears under Home → Cloud |
| Upload the same meeting again with an older note | Cloud note stays; new transcript lines are added |
| Delete everywhere | Gone from Cloud and from On this PC |
