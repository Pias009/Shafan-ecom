# Vercel → Railway: environment variables

Every variable the code reads (scanned from `src/`, `middleware.ts`, `next.config.ts`, `prisma/`, `scripts/`), grouped by the service it comes from.
**No values are in this file.** Copy them from Vercel → Project → Settings → Environment Variables (or `vercel env pull .env.vercel`), then paste into Railway → your service → Variables (the "Raw Editor" accepts a whole `.env` block).

**Legend:** 🔴 required, site breaks without it · 🟠 required for that feature · ⚪ optional / has a default · 🔒 secret (never prefix with `NEXT_PUBLIC_`, never commit)

> `NEXT_PUBLIC_*` values are baked into the JavaScript **at build time**. Set them in Railway *before* the first deploy, and redeploy after changing any of them.

---

## Things Vercel did automatically, and how they're handled now

| # | Vercel feature | Status on Railway |
|---|---|---|
| 1 | Visitor country (`x-vercel-ip-country`) | ✅ Code also reads Cloudflare's `CF-IPCountry`. **You still need Cloudflare in front of Railway** (proxied, orange cloud). Railway sends no country header, so without Cloudflare every visitor is treated as UAE. |
| 2 | Cron jobs in `vercel.json` | ✅ `scripts/cron.mjs` calls the 3 payment-check jobs. Create a second Railway service for it (see checklist step 6). |
| 3 | Variables inside `vercel.json` (`NODE_ENV`, `NEXTAUTH_URL`, `NAQEL_API_URL`) | ⚠️ Add them in Railway yourself. `NAQEL_API_URL` there is Naqel's **dev** server, so confirm the live one. |
| 4 | `/api/*` CORS headers from `vercel.json` | ✅ Not needed. Security headers already live in `next.config.ts`. |
| 5 | Vercel Analytics / Speed Insights | ✅ Only load when `VERCEL` is set, so no 404s on Railway. GA4/GTM keep tracking. |
| 6 | Start command (`output: 'standalone'`) | ✅ `npm run build` copies the static files in (`postbuild`), and `npm start` runs the standalone server on Railway's `PORT`. Railway's defaults work, so no custom commands are needed. |
| 7 | Image uploads (Cloudinary) | ✅ New uploads go to the **Railway Storage Bucket** (section 6b). Existing Cloudinary images keep working. |
| 8 | Cache across copies | ⚠️ Run **one** replica. Homepage/privacy caches live on the server's disk, so with several replicas an admin save refreshes only one. |
| 9 | Database at build time | ⚠️ Some pages (e.g. `/routines`) read MongoDB **during the build**, so `DATABASE_URL` must work and Atlas must allow Railway, or the build fails. |

**Webhooks:** if `www.shanfaglobal.com` keeps the same URLs (only DNS moves to Railway), Stripe, Tabby and Tamara keep working with the **same** secrets. If the domain or paths change, update each endpoint in the provider's dashboard. A new Stripe endpoint gets a **new** `whsec_` secret.

Webhook URLs the providers call:
- Stripe → `/api/payments/stripe/webhook`
- Tabby → `/api/payments/tabby/webhook` (and `/api/webhooks/payments`)
- Tamara → `/api/payments/tamara/webhook` and `/api/payments/tamara/notification`

---

## 1. Core app

| Variable | | Where to get it | Used for |
|---|---|---|---|
| `DATABASE_URL` | 🔴🔒 | MongoDB Atlas → Database → Connect → Drivers (`mongodb+srv://…`). **Atlas → Network Access: allow Railway's outbound IPs, or 0.0.0.0/0** | Prisma, every page |
| `NEXTAUTH_SECRET` | 🔴🔒 | Copy from Vercel. Changing it logs everyone out. New one: `openssl rand -base64 32` | Customer login sessions; also signs admin sessions if `ADMIN_SESSION_SECRET` is empty |
| `NEXTAUTH_URL` | 🔴 | Your live URL: `https://www.shanfaglobal.com` (was in `vercel.json`) | Auth callbacks, email links, payment return URLs |
| `NEXT_PUBLIC_SITE_URL` | 🔴 | `https://www.shanfaglobal.com` | Feeds, sitemap, emails, payment redirects |
| `NEXT_PUBLIC_BASE_URL` | 🔴 | `https://www.shanfaglobal.com` | Tabby/Tamara return URLs |
| `NODE_ENV` | 🔴 | `production` (was in `vercel.json`) | |
| `NEXT_PUBLIC_DEFAULT_CURRENCY` | ⚪ | e.g. `AED` | Analytics currency fallback |

## 2. Admin panel & security

| Variable | | Where to get it | Used for |
|---|---|---|---|
| `ACTIVE_ADMIN_PANELS` | 🔴 | `true` | Without it `/ueadmin` returns 403 |
| `MAINTENANCE_LOCK_AT` | | ISO time, e.g. `2026-12-11T18:00:00Z` | Locks the store and admin at this time; a countdown bar shows for the 12 hours before. Delete it to cancel or unlock |
| `ADMIN_SESSION_SECRET` | 🟠🔒 | Copy from Vercel, or `openssl rand -base64 32` | Signs the `admin-session` cookie (falls back to `NEXTAUTH_SECRET`) |
| `ADMIN_EMAIL` | 🟠 | Your inbox | New-order / payment alert emails |
| `CRON_SECRET` | 🔴🔒 | Copy from Vercel, or `openssl rand -hex 32` | Protects `/api/cron/*`; your Railway cron must send it as `Bearer` |
| `MASTER_ADMIN_ENABLED` / `MASTER_ADMIN_EMAIL` / `MASTER_ADMIN_PASSWORD` | ⚪🔒 | Copy from Vercel if set | Emergency master login |
| `SYNC_SUPER_SECRET` | ⚪🔒 | Copy from Vercel if set | `/api/auth/sync-super` |
| `ADMIN_FIX_TOKEN` | ⚪🔒 | Copy from Vercel if set | `/api/admin/fix-master` repair route |
| `ALLOW_DEVELOPER_LOGIN` | ⚪ | Leave **unset** in production | Dev-only login shortcut |
| `WEBSITE_LOCK_ENABLED`, `SECRET_LOCK_PATH`, `MASTER_LOCK_ID`, `UNLOCK_TOKEN_SECRET` 🔒 | ⚪ | Copy from Vercel if set | "Lock the website" feature |
| `DEMO_ADMIN_*`, `DEMO_SUPERADMIN_*`, `KUWAIT_ADMIN_*` | ⚪🔒 | Only for `npm run db:seed` | Seed accounts; not needed to run the site |

## 3. Google login (optional)

| Variable | | Where | Used for |
|---|---|---|---|
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` 🔒 | ⚪ | Google Cloud Console → APIs & Services → Credentials → OAuth client. **Add the redirect URI `https://www.shanfaglobal.com/api/auth/callback/google`** if the domain changes | "Sign in with Google" |

## 4. Payments

### Stripe (cards) — dashboard.stripe.com
| Variable | | Where | Notes |
|---|---|---|---|
| `STRIPE_SECRET_KEY` | 🔴🔒 | Developers → API keys → Secret key (`sk_live_…`) | Hosted Checkout + PaymentIntents |
| `STRIPE_WEBHOOK_SECRET` | 🔴🔒 | Developers → Webhooks → your endpoint → Signing secret (`whsec_…`) | Same as Vercel if the webhook URL is unchanged |
| `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` | ⚪ | API keys → Publishable key | Listed in `vercel.env.example` but **not read by the code** (cards use Stripe-hosted Checkout). Safe to copy anyway. |

### Tabby (BNPL) — merchant dashboard / your Tabby account manager
| Variable | | Notes |
|---|---|---|
| `TABBY_API_KEY` | 🔴🔒 | Secret key |
| `TABBY_MERCHANT_CODE` | 🔴 | Server-side merchant code |
| `TABBY_WEBHOOK_SECRET` | 🔴🔒 | Set when the webhook was registered (`scripts/register-tabby-webhook.ts`) |
| `NEXT_PUBLIC_TABBY_PUBLIC_KEY` | 🔴 | Public key for the product/cart widgets |
| `NEXT_PUBLIC_TABBY_MERCHANT_CODE` | 🔴 | Same code, for the widgets |
| `TABBY_API_BASE` | ⚪ | Only for the webhook-registration script |

### Tamara (BNPL) — partners.tamara.co
| Variable | | Notes |
|---|---|---|
| `TAMARA_API_URL` | 🔴 | `https://api.tamara.co` (live) or the sandbox URL |
| `TAMARA_ACCESS_TOKEN` | 🔴🔒 | API token |
| `TAMARA_NOTIFICATION_TOKEN` | 🔴🔒 | Notification token, used to verify webhooks |
| `TAMARA_NOTIFICATION_KEY` | ⚪🔒 | Older name some routes still check; set it if Vercel has it |
| `TAMARA_API_KEY` | ⚪🔒 | Only the refund route reads it; set if Vercel has it |
| `NEXT_PUBLIC_TAMARA_PUBLIC_KEY` | 🔴 | Public key for the widgets |

## 5. Email

| Variable | | Where | Notes |
|---|---|---|---|
| `RESEND_API_KEY` | 🔴🔒 | resend.com → API Keys | Main email provider (orders, welcome code) |
| `RESEND_FROM_EMAIL` / `RESEND_FROM_NAME` | 🔴 | A sender on your verified Resend domain | |
| `EMAIL_ENABLED` | 🔴 | `true` | Emails are skipped if not `true` |
| `EMAIL_LOG_ENABLED` | ⚪ | `true`/`false` | |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASS` 🔒 / `SMTP_FROM` | ⚪ | Your SMTP provider | Fallback if Resend fails |
| `DEV_EMAIL_REDIRECT`, `STAGING_EMAIL_REDIRECT`, `DEV_FROM_EMAIL`, `TEST_EMAIL`, `TEST_EMAIL_RECIPIENT` | ⚪ | — | Dev/test only; leave unset in production |

## 6. Images

### 6a. Cloudinary: existing images (console.cloudinary.com → Dashboard / API Keys)

Old product, banner and brand images live here and keep being shown. Keep the account active (don't delete it). The site no longer uploads anything to Cloudinary; these variables are only used by the old one-off scripts in `scripts/`.

| Variable | | |
|---|---|---|
| `CLOUDINARY_CLOUD_NAME` | ⚪ | Old scripts only |
| `CLOUDINARY_API_KEY` | ⚪ | |
| `CLOUDINARY_API_SECRET` | ⚪🔒 | |

### 6b. Railway Storage Bucket: all new images

Required for uploads, including local dev: without these, admin image uploads fail.

Railway → your project → **+ New → Bucket**. Then open the **web service → Variables → Add Reference** and pick the bucket's variables (or paste the values from the bucket's **Credentials** tab). Railway fills these in; you don't type the secrets.

| Variable | | Notes |
|---|---|---|
| `BUCKET` | 🔴 | The S3 bucket name (not `RAILWAY_BUCKET_NAME`) |
| `ENDPOINT` | 🔴 | e.g. `https://t3.storageapi.dev` |
| `ACCESS_KEY_ID` | 🔴🔒 | |
| `SECRET_ACCESS_KEY` | 🔴🔒 | |
| `REGION` | ⚪ | Usually `auto` |
| `S3_FORCE_PATH_STYLE` | ⚪ | `true` only if the bucket's Credentials tab says "path-style" (older buckets) |

How it works: buckets are private, so images are served by the app at `https://www.shanfaglobal.com/api/media/uploads/…`. Uploads are converted to WebP (max 2000px). Thumbnails (`?w=`) are made on first view and saved back to the bucket, so they're instant afterwards. Bucket storage is $0.015/GB-month, with free traffic.

## 7. Shipping

### Naqel — your Naqel / GNTEQ account
| Variable | | Notes |
|---|---|---|
| `NAQEL_API_URL` | 🟠 | Vercel forced `https://dev.gnteq.app` (**dev**). Confirm the production URL with Naqel. |
| `NAQEL_USERNAME` / `NAQEL_PASSWORD` 🔒 | 🟠 | API login |
| `NAQEL_CUSTOMER_CODE` / `NAQEL_BRANCH_CODE` | 🟠 | |
| `NAQEL_SHIPPER_NAME`, `_COMPANY`, `_PHONE`, `_EMAIL`, `_ADDRESS`, `_CITY`, `_COUNTRY` | 🟠 | Your warehouse/sender details on labels |

### Aramex — your Aramex account manager
Two code paths read **different names**, so copy whichever ones Vercel has (setting both is safest):

| Variable | | Notes |
|---|---|---|
| `ARAMEX_USER_NAME` (and `ARAMEX_USER`) | 🟠 | |
| `ARAMEX_PASSWORD` | 🟠🔒 | |
| `ARAMEX_ACCOUNT_NUMBER` (and `ARAMEX_ACCOUNTNO`) | 🟠 | |
| `ARAMEX_ACCOUNT_PIN` (and `ARAMEX_ACCOUNTPIN`) | 🟠🔒 | |
| `ARAMEX_ENTITY`, `ARAMEX_COUNTRYCODE`, `ARAMEX_API_URL` | 🟠 | |
| `ARAMEX_USE_DEV` | ⚪ | Leave unset (= live) |
| `ARAMEX_SHIPPER_NAME`, `_PHONE`, `_EMAIL`, `_ADDRESS`, `_CITY`, `_COUNTRY` | 🟠 | Sender details |

### Shippo / other courier
| Variable | | Notes |
|---|---|---|
| `SHIPPO_API_KEY` 🔒 + `SHIPPO_SHIPPER_NAME`, `_PHONE`, `_EMAIL`, `_ADDRESS`, `_CITY`, `_STATE`, `_ZIP`, `_COUNTRY` | ⚪ | Only if you use Shippo (goshippo.com → Settings → API) |
| `COURIER_API_KEY` | ⚪🔒 | `/api/curiar` route; copy if Vercel has it |

## 8. Tracking & analytics

| Variable | | Where |
|---|---|---|
| `NEXT_PUBLIC_GTM_ID` | 🟠 | tagmanager.google.com → container ID `GTM-…` |
| `NEXT_PUBLIC_GA_ID` / `NEXT_PUBLIC_GA_MEASUREMENT_ID` | 🟠 | GA4 → Admin → Data streams → Measurement ID `G-…` (set both to the same value) |
| `GA4_API_SECRET` | 🟠🔒 | GA4 → Data streams → Measurement Protocol API secrets (server-side purchase events) |
| `NEXT_PUBLIC_GOOGLE_ADS_ID` | ⚪ | Google Ads → conversion ID `AW-…` |
| `NEXT_PUBLIC_FB_PIXEL_ID` | 🟠 | Meta Events Manager → Pixel ID |
| `FB_ACCESS_TOKEN` | 🟠🔒 | Events Manager → Settings → Conversions API → Generate access token |

## 9. Google reviews

| Variable | | Where |
|---|---|---|
| `GOOGLE_PLACES_API_KEY` 🔒 | ⚪ | Google Cloud → Credentials (Places API enabled) |
| `GOOGLE_PLACE_ID` | ⚪ | Your business's Place ID |

## 10. Agent Kira (admin AI)

| Variable | | Where |
|---|---|---|
| `GROQ_API_KEY` | 🟠🔒 | console.groq.com → API Keys (chat, voice transcription, speech) |
| `KIRA_ACCESS_TOKEN` | ⚪🔒 | Unlock token (or set in AppSettings) |
| `KIRA_MODEL`, `KIRA_STT_MODEL`, `KIRA_TTS_MODEL`, `KIRA_TTS_VOICE` | ⚪ | Have defaults |

## 11. Store features

| Variable | | Notes |
|---|---|---|
| `NEXT_PUBLIC_MYSTERY_BOX_PROMO` | ⚪ | `false` hides the checkout Mystery Box card |
| `NEXT_PUBLIC_MYSTERY_BOX_THRESHOLD` | ⚪ | Items needed to unlock (default `3`) |

---

## Don't copy (not read by the code any more)

Found in `.env` / `vercel.env.example` but nothing reads them: `CACHE_TTL_*`, `RATE_LIMIT_*`, `REDIS_URL`, `PUSHER_*` / `NEXT_PUBLIC_PUSHER_*` (live notifications were removed), `NEXT_PUBLIC_SESI_ENABLED`, `NEXT_PUBLIC_SENTRY_DSN`, `SENTRY_AUTH_TOKEN`, `CLOUDINARY_UPLOAD_PRESET`, `COURIER_PROVIDER`, `COURIER_WEBHOOK_SECRET`, `RESEND_WEBHOOK_SECRET`, `TAMARA_WEBHOOK_SECRET`, `TABBY_PUBLIC_KEY`, `KUWAIT_STORE_CODE`, `NEXT_PUBLIC_GSC_VERIFICATION`, `NEXT_PUBLIC_VERCEL_ENV`.

⚠️ **`NEXT_PUBLIC_KUWAIT_ADMIN_EMAIL` / `NEXT_PUBLIC_KUWAIT_ADMIN_PASSWORD`** have what looks like a **real password in `.env.example`, which is committed to git**. Anyone with repo access can read it, and the `NEXT_PUBLIC_` prefix would also send it to every visitor's browser if it were ever set on the host. Don't copy them to Railway, **change that admin's password now**, and replace the value in `.env.example` with a placeholder.

## Move checklist

1. **Fix the database login first.** Locally the `Shanfa` MongoDB user now fails with "bad auth" (password changed or user removed in Atlas). Use the current, working connection string from Vercel.
2. `vercel env pull .env.vercel --environment=production` to get every current value in one file.
3. Railway → **New Project → Deploy from GitHub repo** → this repo. Railway detects Next.js and runs `npm run build` then `npm start`. Leave the build and start commands empty.
4. **Variables** → Raw Editor → paste sections 1–11 (skip the "Don't copy" list). Add `NODE_ENV=production`, `NEXTAUTH_URL` and `NAQEL_API_URL` yourself.
5. **+ New → Bucket**, then add its variables to the web service (section 6b).
6. **Cron service:** + New → GitHub repo (same repo) → name it `cron` → Settings:
   - Custom Start Command: `npm run cron`
   - Cron Schedule: `*/10 * * * *`
   - Variables: `CRON_SECRET` (same value as the web service) and `CRON_TARGET_URL=https://www.shanfaglobal.com`, or the web service's Railway URL until DNS moves
7. **Web service → Settings:**
   - Healthcheck Path: `/api/health`
   - Replicas: 1
   - Networking → Generate Domain (for testing)
8. **Atlas → Network Access:** allow Railway (0.0.0.0/0, or Railway's static outbound IPs on the Pro plan). The build needs it too.
9. Deploy. Test on the Railway URL: homepage, login, admin, **upload an image in admin** (its URL should contain `/api/media/uploads/`), add to cart, a Stripe test payment, an email.
10. **Cloudflare:** add the domain, set the `www` record to the Railway domain (proxied, orange cloud), SSL mode **Full**. Add `www.shanfaglobal.com` as a custom domain in Railway. Country detection then works.
11. Webhook URLs stay the same, so no changes are needed at Stripe, Tabby or Tamara.
12. Delete `.env.vercel` from your machine when done. It holds every secret (it's already in `.gitignore`).

> Railway's `railway.json` "Config as Code" is deprecated, and existing files stop being read on 2026-12-01, so this repo has none. The settings above live in the Railway dashboard.
