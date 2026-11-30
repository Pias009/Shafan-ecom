import { revalidatePath } from "next/cache";
import { bustHomepageCache } from "@/lib/products";

/**
 * Refresh every storefront page that shows admin-managed offers or banners.
 * /offers is cached for 10 minutes, so without this a deleted banner/discount
 * keeps showing there until the cache expires.
 */
export function revalidateOfferSurfaces() {
  bustHomepageCache();
  revalidatePath("/");
  revalidatePath("/offers");
}

/**
 * After any discount change: re-sync auto-apply offer sale prices
 * (src/lib/offer-prices.ts), then refresh the pages that show them.
 * A sync failure is logged but never blocks the admin's save.
 */
export async function refreshOfferPrices() {
  try {
    const { syncOfferPrices } = await import("@/lib/offer-prices");
    const result = await syncOfferPrices();
    if (result.updated > 0) {
      revalidatePath("/products");
      revalidatePath("/products/[id]", "page");
    }
  } catch (error) {
    console.error("[offer-prices] sync failed:", error);
  }
  revalidateOfferSurfaces();
}
