import { prisma } from "@/lib/prisma";
import { isLiveFor } from "@/lib/popup-banner";

// Which promo codes to advertise on product cards. Only codes the admin turned
// "Show on product cards" on for are included. A product can carry several
// codes; a whole-cart code (applyToAll, or no products/brands/categories
// picked, which resolveCoupon treats as whole-cart) goes on every card.
// Display only: nothing here changes a price. Mirrors resolveCoupon, so a
// product already priced by an auto-apply offer (where codes are refused at
// checkout) gets no chip.

export interface ProductPromoCodes {
  /** productId → codes scoped to that product (directly, by brand or by category). */
  codes: Record<string, string[]>;
  /** Codes that cover every product. */
  all: string[];
  /** Products whose price here comes from an auto-apply offer: no code works on them. */
  onSale: string[];
}

/** Product-card promo codes that are live in `country`, newest first. */
export async function getProductPromoCodes(country: string): Promise<ProductPromoCodes> {
  const upper = country.toUpperCase();
  const now = new Date();

  const discounts = await prisma.discount.findMany({
    where: { active: true, status: "ACTIVE", showOnProductCard: true, code: { not: null } },
    select: {
      id: true, code: true, active: true, status: true, countries: true, startDate: true, endDate: true,
      maxUses: true, uses: true, applyToAll: true, brandIds: true, updatedAt: true,
      productDiscounts: { select: { productId: true } },
      categoryDiscounts: { select: { categoryId: true } },
    },
    orderBy: { updatedAt: "desc" },
  });

  const live = discounts.filter((d) => d.code && isLiveFor(d, upper, now));
  if (!live.length) return { codes: {}, all: [], onSale: [] };

  const coversAll = (d: (typeof live)[number]) =>
    d.applyToAll || (!d.productDiscounts.length && !(d.brandIds || []).length && !d.categoryDiscounts.length);
  const scoped = live.filter((d) => !coversAll(d));
  const brandIds = [...new Set(scoped.flatMap((d) => d.brandIds || []))];
  const categoryIds = [...new Set(scoped.flatMap((d) => d.categoryDiscounts.map((c) => c.categoryId)))];

  const [brandProducts, categoryProducts, saleRows] = await Promise.all([
    brandIds.length
      ? prisma.product.findMany({ where: { brandId: { in: brandIds } }, select: { id: true, brandId: true } })
      : Promise.resolve([]),
    categoryIds.length
      ? prisma.productCategory.findMany({
          where: { categoryId: { in: categoryIds } },
          select: { productId: true, categoryId: true },
        })
      : Promise.resolve([]),
    prisma.countryPrice.findMany({
      where: { country: upper, autoDiscountId: { not: null } },
      select: { productId: true },
    }),
  ]);
  const onSale = new Set(saleRows.map((r) => r.productId));

  const byBrand = new Map<string, string[]>();
  for (const p of brandProducts) {
    if (!p.brandId) continue;
    byBrand.set(p.brandId, [...(byBrand.get(p.brandId) || []), p.id]);
  }
  const byCategory = new Map<string, string[]>();
  for (const pc of categoryProducts) {
    byCategory.set(pc.categoryId, [...(byCategory.get(pc.categoryId) || []), pc.productId]);
  }

  const sets = new Map<string, Set<string>>();
  const add = (productId: string, code: string) => {
    let s = sets.get(productId);
    if (!s) sets.set(productId, (s = new Set()));
    s.add(code);
  };

  const all: string[] = [];
  for (const d of live) {
    const code = d.code!.toUpperCase();
    if (coversAll(d)) {
      if (!all.includes(code)) all.push(code);
      continue;
    }
    for (const { productId } of d.productDiscounts) add(productId, code);
    for (const b of d.brandIds || []) for (const id of byBrand.get(b) || []) add(id, code);
    for (const { categoryId } of d.categoryDiscounts) for (const id of byCategory.get(categoryId) || []) add(id, code);
  }

  const codes: Record<string, string[]> = {};
  for (const [productId, s] of sets) if (!onSale.has(productId)) codes[productId] = [...s];
  return { codes, all, onSale: all.length ? [...onSale] : [] };
}
