import { NextRequest, NextResponse } from "next/server";
import { getProductPromoCodes } from "@/lib/product-promo-codes";

// GET /api/products/promo-codes?country=AE
//   → { codes: { [productId]: ["CODE1", "CODE2"] }, all: ["SITEWIDE"], onSale: [productId], applied: { [productId]: "CODE" } }
// for the promo-code chips on product cards. Shared-cached briefly.
export async function GET(request: NextRequest) {
  const raw = (request.nextUrl.searchParams.get("country") || "").trim().toUpperCase();
  const country = /^[A-Z]{2}$/.test(raw) ? raw : "KW"; // site default country
  try {
    const data = await getProductPromoCodes(country);
    return NextResponse.json(data, {
      headers: { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300" },
    });
  } catch (error) {
    console.error("Product promo code lookup failed:", error);
    return NextResponse.json({ codes: {}, all: [], onSale: [], applied: {} });
  }
}
