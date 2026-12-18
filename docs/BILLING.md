# Buy Unlock & Pro

annotated.click is the Netlify site. Purchase, the account, and the Dodo webhook run as one Supabase Edge Function, `billing`. The pages themselves are part of the Vite build.

## Free trial

The Windows app opens without a hard license wall. Browse meetings and take a tour free. Live cues and other Unlock features run during a seven-day trial, then ask for a license when used.

On first status check the app POSTs `https://annotated.click/api/license/trial` with a SHA-256 of a salt plus the Windows MachineGuid (same device id shape as AppSumo seats). The redeem Edge Function stores that hash on `device_trials` once. Uninstall wipes local cache; the same PC still gets the original start time and does not receive another trial. Offline, the app starts a provisional local trial and reconciles to the cloud start when it can reach the server.

## Plan matrix

| Plan | Kind | Dodo env var | What it does |
| --- | --- | --- | --- |
| Local | Free | — | Notes on this PC, no account |
| Unlock · 1 PC | One-time | `DODO_UNLOCK1_PRODUCT_ID` (falls back to `DODO_PAYMENTS_PRODUCT_ID`) | License key, `max_devices = 1` |
| Unlock · 2 PCs | One-time | `DODO_UNLOCK2_PRODUCT_ID` | License key, `max_devices = 2` |
| Unlock · 3 PCs | One-time | `DODO_UNLOCK3_PRODUCT_ID` | License key, `max_devices = 3` |
| Pro · monthly | Subscription | `DODO_PRO_MONTHLY_PRODUCT_ID` | Row in `billing_subscriptions`; `hasPro` on `/api/account` |
| Pro · annual | Subscription | `DODO_PRO_ANNUAL_PRODUCT_ID` | Same as monthly |

Live Dodo product ids are unknown until you create them in the dashboard. Use placeholder `pdt_…` values in Supabase secrets and swap when SKUs exist. `entitlements.bot` is enforced on `POST /api/bot/schedule` (active Pro only). `entitlements.sync` is still a flag until cloud sync ships.

## What the buyer does

1. Click Purchase (landing) or open `https://annotated.click/buy?plan=unlock1` (or `pro`, `pro_annual`, `unlock2`, `unlock3`).
2. `/buy` calls `POST /api/checkout` with `{ "plan": "…" }` and **no sign-in required**. Dodo Checkout opens; the buyer enters email and card there.
3. If the browser already has a signed-in session: Unlock · 1 PC skips checkout when that email already has a Dodo license; Pro skips when an active subscription exists. Unlock · 2/3 PCs can checkout again (separate orders).
4. Dodo posts `payment.succeeded` (and optionally `subscription.*`) to `https://annotated.click/dodo/webhook`. Unlock payments issue an `annotated1` key on `license_orders`. Pro payments upsert `billing_subscriptions`.
5. `/account` still uses an email magic link. It lists every key for that email (including AppSumo), shows `hasPro` / `entitlements`, and offers copy / download / deactivate controls.


AppSumo codes stay separate rows. Each key is tied to `max_devices` on the order. Older rows with `max_devices` null stay unlimited.

## Download

The account page links to `VITE_WINDOWS_INSTALLER_URL`, or to `https://github.com/keithsimkin/crunchcall/releases/latest` when that variable is empty. Put the signed installer on GitHub Releases, or upload the same file to this Netlify site and set the variable to that URL. `ANNOTATED_INSTALLER_URL` is the same choice for the unused Node license server.

## Email

Sign-in links and license keys both go through Resend (`licensing/mail.mjs`) when `RESEND_API_KEY` and `ANNOTATED_MAIL_FROM` are set on the billing function. `/api/auth/magic-link` asks Supabase Auth for a `hashed_token`, then Resend emails a link to `https://annotated.click/account?token_hash=…` (or `/buy`). The browser finishes sign-in with Auth `verify` so Gmail/Google link prefetch cannot burn the one-time Supabase `/verify` URL, and users land on the account UI (with a clear error if the link is expired or already used) instead of the marketing homepage. License mail still runs from the Dodo webhook after payment. The `from` domain must be verified in Resend.

## Deploy

Nothing in this change was applied.

```bash
supabase link --project-ref nnanwekmhkxcwxrbhtld
supabase db push
supabase secrets set \
  DODO_PAYMENTS_API_KEY=… \
  DODO_PAYMENTS_PRODUCT_ID=pdt_unlock1_placeholder… \
  DODO_UNLOCK1_PRODUCT_ID=pdt_unlock1_placeholder… \
  DODO_UNLOCK2_PRODUCT_ID=pdt_unlock2_placeholder… \
  DODO_UNLOCK3_PRODUCT_ID=pdt_unlock3_placeholder… \
  DODO_PRO_MONTHLY_PRODUCT_ID=pdt_pro_monthly_placeholder… \
  DODO_PRO_ANNUAL_PRODUCT_ID=pdt_pro_annual_placeholder… \
  DODO_PAYMENTS_WEBHOOK_KEY=whsec_… \
  DODO_PAYMENTS_ENV=live \
  RESEND_API_KEY=… \
  ANNOTATED_MAIL_FROM='annotated <hello@annotated.click>'
supabase functions deploy billing
supabase functions deploy redeem
```

`ANNOTATED_LICENSE_PRIVATE_KEY` is already the redeem function's signing key. Set it on the project if it is not there yet. `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are injected. `verify_jwt` is false because Dodo cannot send a Supabase JWT. Checkout is public (guest Dodo session). Account routes check the user token themselves.

In the Dodo dashboard, the webhook URL is `https://annotated.click/dodo/webhook` and the events are `payment.succeeded` plus any `subscription.*` events you enable for Pro.

In Supabase Auth, set the site URL to `https://annotated.click` and allow these redirects (wildcards included where supported):

- `https://annotated.click` and `https://annotated.click/**`
- `https://annotated.click/buy`, `https://annotated.click/account`
- `https://annotation1.netlify.app` and `https://annotation1.netlify.app/**`
- `http://127.0.0.1:5173/**` and `http://localhost:5173/**`

On the Netlify site `bespoke-cactus-bc1032`, set `VITE_SUPABASE_URL` to `https://nnanwekmhkxcwxrbhtld.supabase.co` and `VITE_SUPABASE_ANON_KEY` to the anon key, then publish `main`. The build stays `bun run build` and the publish directory stays `dist`.

`netlify.toml` proxies:

- `/api/checkout` → `.../functions/v1/billing/api/checkout`
- `/api/auth/magic-link` → `.../functions/v1/billing/api/auth/magic-link`
- `/api/account` and `/api/account/*` → `.../functions/v1/billing/api/account`
- `/dodo/webhook` → `.../functions/v1/billing/dodo/webhook`
- `/buy`, `/account`, `/privacy`, and `/terms` → `/index.html`

### `/api/account` shape (additions)

```json
{
  "ok": true,
  "email": "buyer@example.com",
  "hasPro": false,
  "entitlements": { "unlock": true, "bot": false, "sync": false },
  "pro": null,
  "orders": [],
  "activations": []
}
```

When Pro is active, `hasPro` is true and `entitlements.bot` / `entitlements.sync` are true. Bot scheduling uses `entitlements.bot`. Sync does not yet.

