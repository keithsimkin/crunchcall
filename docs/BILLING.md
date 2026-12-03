# Buy Unlock & Pro

annotated.click is the Netlify site. Purchase, the account, and the Dodo webhook run as one Supabase Edge Function, `billing`. The pages themselves are part of the Vite build.

## Plan matrix

| Plan | Kind | Dodo env var | What it does |
| --- | --- | --- | --- |
| Local | Free | — | Notes on this PC, no account |
| Unlock · 1 PC | One-time | `DODO_UNLOCK1_PRODUCT_ID` (falls back to `DODO_PAYMENTS_PRODUCT_ID`) | License key, `max_devices = 1` |
| Unlock · 2 PCs | One-time | `DODO_UNLOCK2_PRODUCT_ID` | License key, `max_devices = 2` |
| Unlock · 3 PCs | One-time | `DODO_UNLOCK3_PRODUCT_ID` | License key, `max_devices = 3` |
| Pro · monthly | Subscription | `DODO_PRO_MONTHLY_PRODUCT_ID` | Row in `billing_subscriptions`; `hasPro` on `/api/account` |
| Pro · annual | Subscription | `DODO_PRO_ANNUAL_PRODUCT_ID` | Same as monthly |

Live Dodo product ids are unknown until you create them in the dashboard. Use placeholder `pdt_…` values in Supabase secrets and swap when SKUs exist. Pro entitlements (`entitlements.bot`, `entitlements.sync`) are API flags only — Recall and meeting sync are **not** implemented.

## What the buyer does

1. Click Purchase (landing) or open `https://annotated.click/buy?plan=unlock1` (or `pro`, `pro_annual`, `unlock2`, `unlock3`).
2. Enter an email. Supabase Auth sends a magic link back to `/buy`. There is no password.
3. Pick a SKU on `/buy`, then `POST /api/checkout` with `{ "plan": "unlock1" }` (default `unlock1` when omitted).
4. For **Unlock · 1 PC**, if this email already has a Dodo license, checkout returns `next: "account"` instead of charging again. Pro skips checkout when an active subscription exists. Unlock · 2/3 PCs can checkout again (separate orders).
5. Dodo Checkout opens with plan id in metadata.
6. Dodo posts `payment.succeeded` (and optionally `subscription.*`) to `https://annotated.click/dodo/webhook`. Unlock payments issue an `annotated1` key on `license_orders`. Pro payments upsert `billing_subscriptions`.
7. `/account` lists keys and shows `hasPro` / `entitlements` from the billing function.

AppSumo codes stay separate rows. Each key is tied to `max_devices` on the order. Older rows with `max_devices` null stay unlimited.

## Download

The account page links to `VITE_WINDOWS_INSTALLER_URL`, or to `https://github.com/keithsimkin/crunchcall/releases/latest` when that variable is empty. Put the signed installer on GitHub Releases, or upload the same file to this Netlify site and set the variable to that URL. `ANNOTATED_INSTALLER_URL` is the same choice for the unused Node license server.

## Email

Supabase's built-in mail sends the magic link only. On the free plan those messages are heavily rate-limited, and they cannot carry the license key. The key email goes through `sendLicenseEmail` in `licensing/mail.mjs`. It POSTs to Resend's HTTPS API when both `RESEND_API_KEY` and `ANNOTATED_MAIL_FROM` are set. There is no provider SDK. Resend's free tier is enough for this volume. If the variables are empty, the webhook still stores the key and `/account` shows it. No other sender is wired up. To use a different HTTPS mail API, replace that one function.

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
```

`ANNOTATED_LICENSE_PRIVATE_KEY` is already the redeem function's signing key. Set it on the project if it is not there yet. `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are injected. `verify_jwt` is false because Dodo cannot send a Supabase JWT. Checkout and account routes check the user token themselves.

In the Dodo dashboard, the webhook URL is `https://annotated.click/dodo/webhook` and the events are `payment.succeeded` plus any `subscription.*` events you enable for Pro.

In Supabase Auth, set the site URL to `https://annotated.click` and add redirect URLs:

- `https://annotated.click/buy`
- `https://annotated.click/account`

On the Netlify site `bespoke-cactus-bc1032`, set `VITE_SUPABASE_URL` to `https://nnanwekmhkxcwxrbhtld.supabase.co` and `VITE_SUPABASE_ANON_KEY` to the anon key, then publish `main`. The build stays `bun run build` and the publish directory stays `dist`.

`netlify.toml` proxies:

- `/api/checkout` → `.../functions/v1/billing/api/checkout`
- `/api/account` and `/api/account/*` → `.../functions/v1/billing/api/account`
- `/dodo/webhook` → `.../functions/v1/billing/dodo/webhook`
- `/buy` and `/account` → `/index.html`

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

When Pro is active, `hasPro` is true and `entitlements.bot` / `entitlements.sync` are true (placeholders until product work ships).