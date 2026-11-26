import { NextResponse } from "next/server";
import { couponPaymentMethodError } from "@/lib/coupon";
import { getStripe } from "@/lib/stripe";
import { prisma } from "@/lib/prisma";
import { reopenPendingCheckoutForRetry } from "@/services/checkout/pending-checkout";

export async function POST(req: Request) {
  try {
    const { orderId } = await req.json();

    if (!orderId) {
      return NextResponse.json({ error: "Order ID is required" }, { status: 400 });
    }

    const pendingCheckout = await (prisma as any).pendingCheckout.findUnique({
      where: { id: orderId },
    });

    if (!pendingCheckout) {
      return NextResponse.json({ error: "Order not found" }, { status: 404 });
    }

    // A coupon limited to other payment methods can't be paid with stripe.
    const couponMethodError = await couponPaymentMethodError(pendingCheckout.discountId, "stripe");
    if (couponMethodError) {
      return NextResponse.json({ error: couponMethodError, couponError: true }, { status: 400 });
    }

    // Reopen a cancelled earlier attempt; only a paid checkout is final.
    if (!(await reopenPendingCheckoutForRetry(pendingCheckout.id))) {
      return NextResponse.json({ error: "Order is already paid" }, { status: 400 });
    }

    const totalAmount = pendingCheckout.total || 0;
    if (totalAmount <= 0) {
      return NextResponse.json({ error: "Order total must be greater than 0" }, { status: 400 });
    }

    const stripe = getStripe();
    const currency = pendingCheckout.currency?.toLowerCase() || "aed";
    const code = pendingCheckout.currency?.toUpperCase() || "AED";
    const isThreeDecimal = ["KWD", "BHD", "OMR"].includes(code);
    const multiplier = isThreeDecimal ? 1000 : 100;
    let amount = Math.round(totalAmount * multiplier);
    if (isThreeDecimal) {
      amount = Math.round(amount / 10) * 10;
    }

    const baseUrl = process.env.NEXTAUTH_URL || `http://localhost:3000`;

    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      payment_method_types: ["card"],
      line_items: [
        {
          price_data: {
            currency,
            product_data: { name: "Order Total" },
            unit_amount: amount,
          },
          quantity: 1,
        },
      ],
      metadata: { pendingCheckoutId: pendingCheckout.id },
      // Session-level metadata is NOT copied onto the underlying PaymentIntent
      // by Stripe automatically — the webhook listens for payment_intent.succeeded
      // and reads metadata off the PaymentIntent, so it must be set here too via
      // payment_intent_data, or a real payment leaves no PendingCheckout->Order
      // promotion trail at all (customer charged, no order ever created).
      payment_intent_data: {
        metadata: { pendingCheckoutId: pendingCheckout.id },
      },
      // session_id lets the success page confirm the payment with Stripe
      // directly (/api/payments/stripe/verify) if the webhook is late or missing.
      success_url: `${baseUrl}/checkout/success?pcid=${pendingCheckout.id}&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${baseUrl}/cart?canceled=stripe`,
    });

    // Keep the session id so an unpaid checkout can be traced to its Stripe
    // session (abandoned vs declined) from the dashboard or a script.
    await (prisma as any).pendingCheckout.update({
      where: { id: pendingCheckout.id },
      data: { stripeCheckoutSessionId: session.id, paymentMethod: pendingCheckout.paymentMethod || "stripe" },
    }).catch((err: any) => console.error("Failed to save Stripe session id:", err));

    return NextResponse.json({ url: session.url });
  } catch (error: any) {
    console.error("Stripe Checkout Session failed:", error);
    return NextResponse.json({ error: error.message || "Failed to create checkout session" }, { status: 500 });
  }
}
