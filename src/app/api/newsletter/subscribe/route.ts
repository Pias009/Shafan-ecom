import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getServerAuthSession } from "@/lib/auth";
import { sendEmail } from "@/lib/email";
import { emailKey } from "@/lib/email-key";
import { buildWelcomeEmail, getWelcomeOffer, hasUsedWelcomeOffer } from "@/lib/welcome-offer";

export const dynamic = "force-dynamic";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

// POST /api/newsletter/subscribe - Footer "Claim 10%" sign-up.
// Strict rule: the welcome coupon is emailed ONCE per inbox, ever. Gmail dot/+tag
// variants count as the same inbox, a deleted sign-up keeps its sent record, and
// anyone who already redeemed the code never gets it again. Repeat sign-ups
// succeed silently so the endpoint can't be used to spam an inbox.
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
  const key = emailKey(email);
  if (!EMAIL_RE.test(email) || email.length > 254 || !key) {
    return NextResponse.json({ error: "Please enter a valid email address" }, { status: 400 });
  }

  try {
    const session = await getServerAuthSession().catch(() => null);
    const userId = (session?.user as any)?.id || null;

    // Re-subscribing restores a deleted sign-up; emailSentAt is never cleared.
    await prisma.newsletterSubscriber.upsert({
      where: { email },
      update: { emailKey: key, deletedAt: null, ...(userId ? { userId } : {}) },
      create: { email, emailKey: key, userId },
    });

    // Already emailed to this inbox under any spelling (including legacy rows saved before emailKey).
    const alreadySent = await prisma.newsletterSubscriber.findFirst({
      where: { emailSentAt: { not: null }, OR: [{ emailKey: key }, { email }] },
      select: { id: true },
    });
    if (alreadySent) {
      return NextResponse.json({ success: true, alreadySubscribed: true });
    }

    const offer = await getWelcomeOffer();
    if (!offer) {
      console.warn("Welcome offer coupon is missing or inactive; subscriber saved without a code:", email);
      return NextResponse.json({ success: true, emailSent: false });
    }

    // Already redeemed the code (as a guest or with an account): never send it again.
    if (await hasUsedWelcomeOffer(offer, { userId, email })) {
      return NextResponse.json({ success: true, alreadySubscribed: true });
    }

    // Claim the send atomically so two simultaneous sign-ups can't both email the code.
    const claimed = await prisma.newsletterSubscriber.updateMany({
      where: { email, OR: [{ emailSentAt: null }, { emailSentAt: { isSet: false } }] },
      data: { emailSentAt: new Date(), welcomeCode: offer.code },
    });
    if (claimed.count === 0) {
      return NextResponse.json({ success: true, alreadySubscribed: true });
    }

    const sent = await sendEmail({ to: email, ...buildWelcomeEmail(offer) });
    if (!sent) {
      // Release the claim so the visitor can try again later.
      await prisma.newsletterSubscriber.updateMany({
        where: { email },
        data: { emailSentAt: null, welcomeCode: null },
      });
    }

    return NextResponse.json({ success: true, emailSent: sent });
  } catch (error) {
    console.error("Newsletter subscribe error:", error);
    return NextResponse.json({ error: "Something went wrong. Please try again." }, { status: 500 });
  }
}
