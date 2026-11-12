import { getStripe } from "@/lib/stripe";

export async function createPaymentIntent(amount: number, orderId: string, customerEmail?: string, currency: string = "usd") {
  const stripe = getStripe();
  
  try {

    // Amount already normalized by caller using the Stripe normalization protocol:
    // 3-decimal currencies (KWD, BHD, OMR) × 1000, 2-decimal currencies (AED, SAR, QAR, USD) × 100
    const finalAmount = amount;

    const paymentIntent = await stripe.paymentIntents.create({
      amount: finalAmount,
      currency: currency.toLowerCase(),
      receipt_email: customerEmail,
      metadata: {
        orderId: orderId,
        pendingCheckoutId: orderId,
      },
      payment_method_types: ['card'],
    });

    return paymentIntent;
  } catch (error: any) {
    console.error("STRIPE SDK ERROR:", {
      message: error.message,
      type: error.type,
      code: error.code
    });
    throw new Error(`Stripe: ${error.message}`);
  }

}

export async function verifyStripeWebhook(body: string, signature: string) {
  // Check config before touching the Stripe client, and tag config errors
  // distinctly from real signature failures. Without this, a missing env var
  // here looks IDENTICAL to a bad signature from Stripe's side (both surfaced
  // as a generic 400 "Invalid signature") — making a config mistake
  // indistinguishable from an actual attack/misconfiguration in Stripe's
  // Dashboard webhook logs, the only place most people check first.
  // Trim stray quotes/whitespace from a pasted value, and allow several
  // comma-separated secrets (rotation, or one endpoint per domain/mode).
  const secrets = (process.env.STRIPE_WEBHOOK_SECRET || "")
    .split(",")
    .map((s) => s.trim().replace(/^["']|["']$/g, ""))
    .filter(Boolean);
  if (secrets.length === 0) {
    const err = new Error("STRIPE_WEBHOOK_SECRET is not configured");
    (err as any).isConfigError = true;
    throw err;
  }

  let stripe;
  try {
    stripe = getStripe();
  } catch (error: any) {
    const err = new Error(`Stripe client unavailable: ${error.message}`);
    (err as any).isConfigError = true;
    throw err;
  }

  let lastError: any;
  for (const secret of secrets) {
    try {
      return stripe.webhooks.constructEvent(body, signature, secret);
    } catch (error: any) {
      lastError = error;
    }
  }
  // Shape only (never the secret itself) so a mismatched key is diagnosable in logs.
  console.error(
    "Stripe Webhook Verification Error:",
    lastError?.message,
    `| configured secrets: ${secrets.map((s) => `${s.startsWith("whsec_") ? "whsec_…" : "not whsec_"} (${s.length} chars)`).join(", ")}`
  );
  throw new Error(`Webhook Error: ${lastError?.message}`);
}
