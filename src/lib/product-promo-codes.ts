import { prisma } from "@/lib/prisma";
import { isLiveFor } from "@/lib/popup-banner";

// Which promo code (if any) to advertise on each product card. Only codes the
// admin scoped to specific products, brands or categories are shown — a
// whole-cart code would otherwise stamp every card on the site.

/** productId → coupon code, for codes that are live in `country`. */
export async function getProductPromoCodes(country: string): Promise<Record<string, string>> {
  const upper = country.toUpperCase();
  const now = new Date();

  const discounts = await prisma.discount.findMany({
    where: { active: true, status: "ACTIVE", applyToAll: false, code: { not: null } },
    select: {
      id: true, code: true, active: true, status: true, countries: true, startDate: true, endDate: true,
      maxUses: true, uses: true, brandIds: true, updatedAt: true,
      productDiscounts: { select: { productId: true } },
      categoryDiscounts: { select: { categoryId: true } },
    },
    // Oldest first, so a newer code overwrites an older one on the same product.
    orderBy: { updatedAt: "asc" },
  });

  const live = discounts.filter((d) => d.code && isLiveFor(d, upper, now));
  if (!live.length) return {};

  const brandIds = [...new Set(live.flatMap((d) => d.brandIds || []))];
  const categoryIds = [...new Set(live.flatMap((d) => d.categoryDiscounts.map((c) => c.categoryId)))];

  const [brandProducts, categoryProducts] = await Promise.all([
    brandIds.length
      ? prisma.product.findMany({ where: { brandId: { in: brandIds } }, select: { id: true, brandId: true } })
      : Promise.resolve([]),
    categoryIds.length
      ? prisma.productCategory.findMany({
          where: { categoryId: { in: categoryIds } },
          select: { productId: true, categoryId: true },
        })
      : Promise.resolve([]),
  ]);

  const byBrand = new Map<string, string[]>();
  for (const p of brandProducts) {
    if (!p.brandId) continue;
    byBrand.set(p.brandId, [...(byBrand.get(p.brandId) || []), p.id]);
  }
  const byCategory = new Map<string, string[]>();
  for (const pc of categoryProducts) {
    byCategory.set(pc.categoryId, [...(byCategory.get(pc.categoryId) || []), pc.productId]);
  }

  const result: Record<string, string> = {};
  for (const d of live) {
    const code = d.code!.toUpperCase();
    for (const { productId } of d.productDiscounts) result[productId] = code;
    for (const b of d.brandIds || []) for (const id of byBrand.get(b) || []) result[id] = code;
    for (const { categoryId } of d.categoryDiscounts) for (const id of byCategory.get(categoryId) || []) result[id] = code;
  }
  return result;
}
