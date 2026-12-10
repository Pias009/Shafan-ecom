// Scheduled maintenance lock. Runs in middleware, so no database and no Node APIs.
//
// MAINTENANCE_LOCK_AT (ISO date with timezone, e.g. 2026-12-11T18:00:00Z) is when the
// site locks. The countdown bar shows for the 12 hours before it. Remove the variable to
// cancel the countdown or unlock the site: the admin panel is locked too, so the switch
// has to live outside it.

export const MAINTENANCE_NOTICE_MS = 12 * 60 * 60 * 1000;

export function getMaintenance(now = Date.now()) {
  const raw = process.env.MAINTENANCE_LOCK_AT?.trim();
  const at = raw ? Date.parse(raw) : NaN;
  if (Number.isNaN(at)) return { lockAt: null, announced: false, locked: false };
  return {
    lockAt: at,
    announced: now >= at - MAINTENANCE_NOTICE_MS,
    locked: now >= at,
  };
}

// Still answered while locked. A shopper can pay on Stripe/Tabby/Tamara's own page after
// the lock starts; without these their payment would be taken and no order recorded.
// Cron jobs check CRON_SECRET. Railway needs /api/health to consider a deploy healthy.
const OPEN_WHILE_LOCKED = new Set([
  "/api/maintenance",
  "/api/health",
  "/api/webhooks/payments",
  "/api/payments/stripe/webhook",
  "/api/payments/tabby/webhook",
  "/api/payments/tamara/webhook",
  "/api/payments/tamara/notification",
  "/api/cron/stripe-verify",
  "/api/cron/tabby-verify",
  "/api/cron/tamara-verify",
  "/api/cron/sync-offer-prices",
]);

export function isOpenWhileLocked(pathname: string) {
  return OPEN_WHILE_LOCKED.has(pathname.replace(/\/+$/, ""));
}

// Self-contained (no scripts, no external files) so nothing on the page can be used.
export const MAINTENANCE_PAGE = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<meta http-equiv="refresh" content="60">
<title>Under Maintenance | SHANFA</title>
<style>
*{margin:0;padding:0;box-sizing:border-box}
html,body{height:100%;overflow:hidden}
body{position:fixed;inset:0;display:flex;align-items:center;justify-content:center;padding:24px;
background:#540434;color:#fff;text-align:center;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;
user-select:none;-webkit-user-select:none;touch-action:none;cursor:not-allowed}
main{max-width:520px}
svg{width:64px;height:64px;margin-bottom:28px}
.brand{font-size:14px;font-weight:700;letter-spacing:.35em;margin-bottom:20px;color:#f9a8d4}
h1{font-size:clamp(30px,7vw,46px);line-height:1.1;margin-bottom:18px}
p{font-size:17px;line-height:1.6;color:#fce7f3}
p+p{margin-top:14px;font-size:15px;color:#f5c2dd}
</style>
</head>
<body>
<main>
<svg viewBox="0 0 24 24" fill="none" stroke="#f9a8d4" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>
<div class="brand">SHANFA</div>
<h1>Under Maintenance</h1>
<p>The site is locked while we work on it. We'll be back soon.</p>
<p>Already paid? Your order is safe and will be confirmed by email.</p>
</main>
</body>
</html>`;
