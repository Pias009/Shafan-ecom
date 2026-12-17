# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
npm run dev          # Start dev server (Next.js + Turbopack)
npm run build        # Production build
npm run type-check   # TypeScript validation (no emit)
npm run lint         # ESLint
npm run db:push      # Push Prisma schema to MongoDB
npm run db:seed      # Seed database
npm run mail-test    # Test email rendering
```

There is no automated test suite. Validation is done via `type-check` and `lint`.

## Architecture

### Multi-Region Store System
The platform serves 6 GCC countries (AE, SA, KW, BH, OM, QA). Country/currency resolution happens in `middleware.ts` — it checks query params, pathname suffixes (`_AE`, `_SA`…), then Vercel geo headers, defaulting to Kuwait. The resolved `store_code` cookie is read by `useCountryStore` (Zustand) throughout the client.

Every product has a `countryPrices[]` array. The `hasValidPrice(product, country)` utility in `src/lib/product-utils.ts` must gate any product displayed to users — products without a price for the current country must never appear.

### State Management
Three core Zustand stores in `src/lib/`:
- `cart-store.ts` — cart items, coupon, address flag, country-aware price refresh
- `country-store.ts` — selected country + currency, hydration state
- `currency-store.ts` — active currency symbol

All stores use persistence. Wait for `_hasHydrated` from `useCountryStore` before rendering prices to prevent flash.

### Payment Flow
Three payment providers coexist:
- **Stripe** — card payments, managed via `src/lib/stripe.ts`
- **Tabby** — BNPL, GCC-specific
- **Tamara** — BNPL, GCC-specific

Order creation is in `/api/create-order`. Payment is finalised at `/checkout/payment/[orderId]`. Webhook endpoints are in `/api/payment/`.

### Admin Panel
Lives at `/ueadmin`. Completely bypasses `MainStoreLayout` and `ClientLayout` (checked via `pathname.startsWith('/ueadmin')` in both). Controlled by `ACTIVE_ADMIN_PANELS` env var — middleware returns 403 for `/ueadmin` unless it is `"true"`.

- **Auth:** the `admin-session` cookie is an HMAC-signed token (`src/lib/admin-token.ts`, keyed by `ADMIN_SESSION_SECRET` or `NEXTAUTH_SECRET`). Middleware verifies the signature for `/ueadmin` pages; `src/lib/admin-session.ts` resolves the user (20s in-memory cache). Every `/api/admin/*` route must guard itself with `requireAdminApi()` / `getAdminApiSession()` — middleware does not cover API routes.
- **Shell:** `ueadmin/layout.tsx` resolves the session once on the server and passes it to the client shell (`_components/UeAdminLayoutContent.tsx`). Read it with `useAdminSession()` (context, no fetch). Navigation lives in `_components/admin-nav.ts` (sidebar, breadcrumbs and ⌘K palette all read it).
- **Styling:** `ueadmin/admin.css` normalises legacy loud utilities inside `.admin-scope`; add `adm-raw` to a wrapper to opt a bespoke screen out. New pages should use the primitives in `_components/ui.tsx`.

### Layout Bypass Pattern
Routes that need full-screen custom layouts bypass the global nav/footer by adding their path prefix to two files:
- `src/components/MainStoreLayout.tsx` — add `pathname.startsWith('/your-route')`
- `src/components/ClientLayout.tsx` — add same check to suppress `FloatingCartButton`

### Extracted Modules
The Sesi AI chatbot, the `/doctor-sasi` landing page, and the Pusher live order notifications were removed from the site and packaged under `extracted/` (excluded from `tsconfig.json` and ESLint). See `extracted/README.md` before re-adding any of them. Agent Kira (`/ueadmin/kira`) has also been removed from the admin panel.

### Tracking & Analytics
All analytics events go through the GTM data layer via `src/lib/datalayer.ts`. `trackAddToCart`, `trackPurchase`, etc. are typed helpers. GTM is loaded in `src/components/GTMProvider.tsx`. Meta Pixel and GA run in parallel via their own providers. Do not call `window.dataLayer.push` directly — always use the typed helpers.

### Product Data Flow
`getHomePageData()` in `src/lib/products.ts` fetches all home sections in parallel. The `isDummyProduct()` check in `HomeClient.tsx` filters out seed data products by name/brand. Products must pass `hasValidPrice(p, selectedCountry)` before being rendered anywhere on the client.

### Image Handling
New images (admin uploads via `/api/admin/upload`, and product images imported from URLs) go only to the Railway Storage Bucket through `src/lib/storage.ts` and are served by `/api/media/[...path]` (buckets are private; `?w=` returns a resized WebP that is cached back into the bucket). Existing images stay on Cloudinary; `getOptimizedUrl` in `src/lib/cloudinary-url.ts` handles both hosts. Without the bucket variables (`BUCKET`, `ENDPOINT`, `ACCESS_KEY_ID`, `SECRET_ACCESS_KEY`) uploads fail; there is no Cloudinary fallback, and image bytes (data: URIs) must never be saved to MongoDB. The global `next.config.ts` allows all remote image hosts. The `img` tag in `globals.css` has `pointer-events: none` and `user-drag: none` for content protection — this is intentional and must not be changed.

### Hosting (Railway)
Deployed on Railway: `npm run build` (a `postbuild` step copies static files into `.next/standalone`) then `npm start` (`scripts/start.mjs` runs the standalone server on `PORT`). Cron jobs run from a separate Railway service with `npm run cron` (`scripts/cron.mjs`) every 10 minutes. Visitor country comes from `x-vercel-ip-country` or Cloudflare's `cf-ipcountry`. Full setup and variable list: `docs/railway-env-vars.md`.

### Key Environment Variables
See `vercel.env.example` for the full list. Critical ones:
- `DATABASE_URL` — MongoDB connection string
- `NEXTAUTH_SECRET`, `NEXTAUTH_URL`
- `STRIPE_SECRET_KEY`, `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`
- `BUCKET`, `ENDPOINT`, `ACCESS_KEY_ID`, `SECRET_ACCESS_KEY` — image uploads (Railway bucket)
