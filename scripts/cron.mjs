// Railway cron service: replaces the `crons` block in vercel.json.
// Calls each scheduled job on the web service, then exits (Railway skips the
// next run if this process is still alive). Schedule: every 10 minutes.
//
// Env: CRON_SECRET (same value as the web service)
//      CRON_TARGET_URL (optional) - web service URL; defaults to NEXT_PUBLIC_SITE_URL
// Payment checks, then auto-apply offer sale prices (offers that started, ended or ran out).
const JOBS = ["/api/cron/tamara-verify", "/api/cron/tabby-verify", "/api/cron/stripe-verify", "/api/cron/sync-offer-prices"];

const base = (process.env.CRON_TARGET_URL || process.env.NEXT_PUBLIC_SITE_URL || "").replace(/\/+$/, "");
const secret = process.env.CRON_SECRET;

if (!base) {
  console.error("[cron] Set CRON_TARGET_URL (or NEXT_PUBLIC_SITE_URL) to the web service URL");
  process.exit(1);
}
if (!secret) {
  console.error("[cron] CRON_SECRET is not set - the cron endpoints would reject the call");
  process.exit(1);
}

let failed = 0;
for (const path of JOBS) {
  const started = Date.now();
  try {
    const res = await fetch(base + path, {
      headers: { Authorization: `Bearer ${secret}` },
      signal: AbortSignal.timeout(120_000),
    });
    const text = (await res.text()).slice(0, 300);
    console.log(`[cron] ${path} -> ${res.status} in ${Date.now() - started}ms ${text}`);
    if (!res.ok) failed++;
  } catch (error) {
    failed++;
    console.error(`[cron] ${path} failed after ${Date.now() - started}ms:`, error?.message || error);
  }
}

process.exit(failed ? 1 : 0);
