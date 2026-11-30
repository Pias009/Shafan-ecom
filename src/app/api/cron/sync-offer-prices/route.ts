import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { syncOfferPrices } from "@/lib/offer-prices";
import { revalidateOfferSurfaces } from "@/lib/revalidate-offers";

export const dynamic = "force-dynamic";

const CRON_SECRET = process.env.CRON_SECRET;

/**
 * Every 10 minutes (Railway cron service, scripts/cron.mjs): keeps auto-apply
 * offer sale prices correct when an offer starts, ends or runs out without
 * anyone saving anything in admin. Only changed prices are written.
 */
export async function GET(request: Request) {
  const authHeader = request.headers.get("authorization");
  if (!CRON_SECRET || authHeader !== `Bearer ${CRON_SECRET}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const result = await syncOfferPrices();
    if (result.updated > 0) {
      revalidateOfferSurfaces();
      revalidatePath("/products");
      revalidatePath("/products/[id]", "page");
    }
    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    console.error("[offer-prices] cron sync failed:", error);
    return NextResponse.json({ success: false, error: "Sync failed" }, { status: 500 });
  }
}
