import { prisma } from "@/lib/prisma";
import { customerUsageError } from "@/lib/discount-usage";
import { isAutoPriceOffer, offerSaleByProduct } from "@/lib/offer-prices";
import { couponMethodsLabel, PAYMENT_METHOD_LABELS, type CouponRule, type CouponType } from "@/lib/coupon-math";

// Single source of truth for "is this code valid, and which cart products does
// it cover?" — used by /api/coupons/validate (cart preview) and create-order.

const OBJECT_ID = /^[a-f0-9]{24}$/i;

export type ResolvedCoupon =
  | { ok: true; discountId: string; code: string; description: string | null; rule: CouponRule }
  | { ok: false; error: string; usageLimitReached?: boolean };

export async function resolveCoupon(input: {
  code: string;
  country: string;
  productIds: string[];
  userId?: string | null;
  email?: string | null;
  /** Billing/shipping addresses too, so a single-use code can't be reused under another email. */
  emails?: (string | null | undefined)[];
  /** The checkout payment method, when known; checked against the code's allowed methods. */
  paymentMethod?: string | null;
}): Promise<ResolvedCoupon> {
  const code = input.code.trim();
  const country = input.country.toUpperCase();
  if (!code) return { ok: false, error: "Coupon code required" };

  const discount = await prisma.discount.findFirst({
    where: { code: { equals: code, mode: "insensitive" } },
    include: {
      productDiscounts: { select: { productId: true } },
      categoryDiscounts: { select: { categoryId: true } },
    },
  });

  if (!discount || !discount.active || discount.status !== "ACTIVE") {
    return { ok: false, error: "Invalid or expired coupon" };
  }
  if (discount.countries?.length && !discount.countries.includes(country)) {
    return { ok: false, error: "This coupon is not valid in your country" };
  }
  const now = new Date();
  if (discount.startDate && discount.startDate > now) return { ok: false, error: "Coupon not yet active" };
  if (discount.endDate && discount.endDate < now) return { ok: false, error: "Coupon has expired" };
  if (discount.maxUses && discount.uses >= discount.maxUses) {
    return { ok: false, error: "Coupon usage limit reached" };
  }

  const usageError = await customerUsageError(discount, { userId: input.userId, email: input.email, emails: input.emails });
  if (usageError) return { ok: false, error: usageError, usageLimitReached: true };

  // Scope. A code with no products/brands/categories selected keeps its
  // historical whole-cart behaviour; otherwise only matching products qualify.
  const productSet = new Set(discount.productDiscounts.map((p) => p.productId));
  const brandSet = new Set(discount.brandIds || []);
  const categorySet = new Set(discount.categoryDiscounts.map((c) => c.categoryId));
  const targeted = !discount.applyToAll && (productSet.size > 0 || brandSet.size > 0 || categorySet.size > 0);

  let eligibleProductIds: string[] | null = null;
  if (targeted) {
    const ids = [...new Set(input.productIds.filter((id) => OBJECT_ID.test(id)))];
    const products = ids.length
      ? await prisma.product.findMany({
          where: { id: { in: ids } },
          select: { id: true, brandId: true, productCategories: { select: { categoryId: true } } },
        })
      : [];
    eligibleProductIds = products
      .filter(
        (p) =>
          productSet.has(p.id) ||
          (p.brandId && brandSet.has(p.brandId)) ||
          p.productCategories.some((c) => categorySet.has(c.categoryId))
      )
      .map((p) => p.id);

    if (eligibleProductIds.length === 0) {
      return { ok: false, error: "This coupon doesn't apply to the products in your cart" };
    }
  }

  // One discount per item. An auto-apply offer already lowered the price of the
  // items it covers, so its own code adds nothing on top.
  const label = (discount.code || code).toUpperCase();
  if (isAutoPriceOffer(discount)) {
    return { ok: false, error: `${label} is already applied automatically: the discounted price is in your cart` };
  }

  // No double discounts: items already priced by an auto-apply offer (sale price)
  // are left out of every coupon, including whole-cart codes.
  const cartIds = [...new Set(input.productIds.filter((id) => OBJECT_ID.test(id)))];
  const onSale = await offerSaleByProduct(cartIds, country);
  if (onSale.size > 0) {
    const base = eligibleProductIds ?? cartIds;
    eligibleProductIds = base.filter((id) => !onSale.has(id));
    if (eligibleProductIds.length === 0) {
      return {
        ok: false,
        error: `${label} can't be added: the items it covers already have an automatic discount (one discount per item)`,
      };
    }
  }

  const paymentMethods = (discount.paymentMethods || []).filter(Boolean);
  if (paymentMethods.length && input.paymentMethod && !paymentMethods.includes(input.paymentMethod)) {
    return { ok: false, error: `This code only works when paying with ${couponMethodsLabel(paymentMethods)}` };
  }

  // Per-country value / minimum / cap in that country's currency, else the defaults.
  const perCountry = (json: unknown) => {
    const v = (json as Record<string, number> | null)?.[country];
    return typeof v === "number" && v > 0 ? v : null;
  };
  const maxLimit = perCountry(discount.countryMaxLimits) || discount.maxLimitAmount || null;
  const value = perCountry(discount.countryValues) ?? discount.value;
  const minOrder = perCountry(discount.countryMinOrders) ?? (discount.minimumOrderValue || null);

  return {
    ok: true,
    discountId: discount.id,
    code: discount.code || code.toUpperCase(),
    description: discount.description,
    rule: {
      type: discount.discountType as CouponType,
      value,
      maxLimit,
      minOrder,
      eligibleProductIds,
      paymentMethods: paymentMethods.length ? paymentMethods : null,
    },
  };
}

const COUPON_COUNTRIES = ["AE", "KW", "BH", "SA", "OM", "QA"];

/** Keeps only positive numbers for known countries; null when nothing is set. */
export function cleanCountryAmounts(raw: unknown): Record<string, number> | null {
  if (!raw || typeof raw !== "object") return null;
  const out: Record<string, number> = {};
  for (const [code, v] of Object.entries(raw as Record<string, unknown>)) {
    const n = Number(v);
    if (COUPON_COUNTRIES.includes(code) && v !== "" && v !== null && Number.isFinite(n) && n > 0) out[code] = n;
  }
  return Object.keys(out).length ? out : null;
}

/** Keeps only known checkout payment method keys. */
export function cleanPaymentMethods(raw: unknown): string[] {
  return Array.isArray(raw) ? [...new Set(raw.filter((m): m is string => typeof m === "string" && m in PAYMENT_METHOD_LABELS))] : [];
}

/**
 * Payment-session guard: the order total already includes the coupon, so a
 * code limited to e.g. Tabby must not be paid with another method (the payment
 * page lets the buyer switch). Returns an error message, or null when allowed.
 */
export async function couponPaymentMethodError(discountId: string | null | undefined, method: string): Promise<string | null> {
  if (!discountId) return null;
  const d = await prisma.discount.findUnique({ where: { id: discountId }, select: { code: true, paymentMethods: true } });
  const methods = (d?.paymentMethods || []).filter(Boolean);
  if (!methods.length || methods.includes(method)) return null;
  return `Coupon ${d?.code || ""} only works with ${couponMethodsLabel(methods)}. Pay with ${methods.length === 1 ? "that method" : "one of those"}, or go back to the cart and remove the coupon.`;
}
