import { NextRequest, NextResponse } from "next/server";
import { getAdminApiSession } from "@/lib/admin-session";
import { prisma } from "@/lib/prisma";
import { bestOfferPrice, loadAutoOffers } from "@/lib/offer-prices";

export const dynamic = "force-dynamic";

// POST /api/admin/products/offer-preview
// Body: { productId?, brandName?, categoryIds?: string[], prices: [{ country, price, currency }] }
// Live preview for the product add/edit forms: the sale price each currency
// gets from the live auto-apply offers. Read-only; saving the product applies it.
export async function POST(req: NextRequest) {
  const session = await getAdminApiSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json().catch(() => null);
  if (!body || !Array.isArray(body.prices)) return NextResponse.json({ error: "prices are required" }, { status: 400 });

  try {
    const productId = typeof body.productId === "string" && /^[a-f0-9]{24}$/i.test(body.productId) ? body.productId : null;
    const brandName = typeof body.brandName === "string" ? body.brandName.trim() : "";
    const brand = brandName
      ? await prisma.brand.findFirst({ where: { name: { equals: brandName, mode: "insensitive" } }, select: { id: true } })
      : null;
    const categoryIds = (Array.isArray(body.categoryIds) ? body.categoryIds : []).filter(
      (id: unknown): id is string => typeof id === "string" && /^[a-f0-9]{24}$/i.test(id)
    );

    const offers = await loadAutoOffers();
    const scope = { id: productId, brandId: brand?.id ?? null, categoryIds };
    const result = body.prices.slice(0, 20).map((p: { country?: string; price?: number; currency?: string }) => {
      const country = String(p.country || "").toUpperCase().slice(0, 2);
      const regular = Number(p.price) || 0;
      const currency = String(p.currency || "");
      const best = regular > 0 ? bestOfferPrice(offers, scope, country, regular, currency) : null;
      return best
        ? {
            country,
            regular,
            sale: best.price,
            percentOff: Math.round((1 - best.price / regular) * 100),
            offer: { id: best.offer.id, code: best.offer.code, name: best.offer.name },
          }
        : { country, regular, sale: null, percentOff: 0, offer: null };
    });

    return NextResponse.json({ offers: result, liveOfferCount: offers.length });
  } catch (error) {
    console.error("[offer-preview] failed:", error);
    return NextResponse.json({ error: "Preview failed" }, { status: 500 });
  }
}
