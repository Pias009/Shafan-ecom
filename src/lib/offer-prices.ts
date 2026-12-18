import { prisma } from "@/lib/prisma";
import { isLiveFor } from "@/lib/popup-banner";

// Auto-apply offers -> per-country sale prices.
//
// A Discount with "Auto-apply" ticked turns into a sale price on every product
// it covers (products, brands, categories, or the whole store). The engine
// writes that price into CountryPrice.discountPrice, which every page, the
// cart, checkout (create-order) and the feeds already read, so the regular
// price shows crossed out and the sale price is what customers pay.
//
// CountryPrice.autoDiscountId records which offer set the price, and
// manualDiscountPrice keeps an admin-set sale price so it comes back when the
// offer ends. The lower of the two wins. Coupon codes skip products whose price
// came from an offer (see resolveCoupon), so nothing is discounted twice.
//
// Re-run by: discount create/update/delete, product create/update, and the
// cron service every 10 minutes (offers starting, ending or running out).

const THREE_DECIMALS = new Set(["KWD", "BHD", "OMR"]);

export function roundForCurrency(amount: number, currency: string): number {
  const f = THREE_DECIMALS.has((currency || "").toUpperCase()) ? 1000 : 100;
  return Math.round(amount * f) / f;
}

export interface AutoOffer {
  id: string;
  code: string | null;
  name: string;
  discountType: string;
  value: number;
  countryValues: Record<string, number> | null;
  countryMaxLimits: Record<string, number> | null;
  maxLimitAmount: number | null;
  countries: string[];
  applyToAll: boolean;
  productIds: Set<string>;
  brandIds: Set<string>;
  categoryIds: Set<string>;
  startDate: Date | null;
  endDate: Date | null;
  maxUses: number | null;
  uses: number;
  active: boolean;
  status: string;
}

export interface ProductScope {
  id?: string | null;
  brandId?: string | null;
  categoryIds?: string[];
}

export interface OfferPrice {
  price: number;
  offer: AutoOffer;
}

const hasAnyAmount = (json: unknown): boolean =>
  !!json && typeof json === "object" && Object.values(json as Record<string, unknown>).some((v) => Number(v) > 0);

const perCountry = (json: unknown, country: string): number | null => {
  const v = (json as Record<string, number> | null)?.[country];
  return typeof v === "number" && v > 0 ? v : null;
};

/**
 * Whether a discount becomes a sale price: "Auto-apply" ticked, percentage or
 * fixed amount, and no minimum order (a whole-cart rule that can't be honoured
 * per product, so those always stay coupon codes). "Show code on product cards"
 * doesn't matter here: on its own it only advertises the code; with auto-apply
 * the card shows the lowered price and the code as applied.
 */
export function isAutoPriceOffer(d: {
  autoApply?: boolean | null;
  discountType: string;
  minimumOrderValue?: number | null;
  countryMinOrders?: unknown;
}): boolean {
  return (
    !!d.autoApply &&
    (d.discountType === "PERCENTAGE" || d.discountType === "FIXED_AMOUNT") &&
    !(d.minimumOrderValue && d.minimumOrderValue > 0) &&
    !hasAnyAmount(d.countryMinOrders)
  );
}

/** Every auto-apply offer that is live right now (any country). */
export async function loadAutoOffers(now = new Date()): Promise<AutoOffer[]> {
  const rows = await prisma.discount.findMany({
    where: { autoApply: true, active: true, status: "ACTIVE" },
    select: {
      id: true, code: true, name: true, discountType: true, value: true, countryValues: true, countryMaxLimits: true,
      maxLimitAmount: true, countries: true, applyToAll: true, brandIds: true, startDate: true, endDate: true,
      maxUses: true, uses: true, active: true, status: true, minimumOrderValue: true, countryMinOrders: true, autoApply: true,
      productDiscounts: { select: { productId: true } },
      categoryDiscounts: { select: { categoryId: true } },
    },
  });
  return rows
    .filter(isAutoPriceOffer)
    .filter((d) => (!d.startDate || d.startDate <= now) && (!d.endDate || d.endDate >= now))
    .map((d) => ({
      id: d.id,
      code: d.code,
      name: d.name,
      discountType: d.discountType,
      value: d.value,
      countryValues: (d.countryValues as Record<string, number> | null) ?? null,
      countryMaxLimits: (d.countryMaxLimits as Record<string, number> | null) ?? null,
      maxLimitAmount: d.maxLimitAmount ?? null,
      countries: d.countries || [],
      applyToAll: d.applyToAll,
      productIds: new Set(d.productDiscounts.map((p) => p.productId)),
      brandIds: new Set(d.brandIds || []),
      categoryIds: new Set(d.categoryDiscounts.map((c) => c.categoryId)),
      startDate: d.startDate,
      endDate: d.endDate,
      maxUses: d.maxUses,
      uses: d.uses || 0,
      active: d.active,
      status: d.status,
    }));
}

export function offerCovers(offer: AutoOffer, product: ProductScope): boolean {
  if (offer.applyToAll) return true;
  if (product.id && offer.productIds.has(product.id)) return true;
  if (product.brandId && offer.brandIds.has(product.brandId)) return true;
  return (product.categoryIds || []).some((c) => offer.categoryIds.has(c));
}

/** Sale price this offer gives `regular` in `country`, or null if it doesn't apply there. */
export function computeOfferPrice(offer: AutoOffer, country: string, regular: number, currency: string): number | null {
  const now = new Date();
  if (!(regular > 0) || !isLiveFor(offer, country, now)) return null;
  const value = perCountry(offer.countryValues, country) ?? offer.value;
  if (!(value > 0)) return null;
  let off = offer.discountType === "PERCENTAGE" ? (regular * Math.min(value, 100)) / 100 : value;
  const cap = perCountry(offer.countryMaxLimits, country) ?? offer.maxLimitAmount;
  if (cap && cap > 0) off = Math.min(off, cap);
  const sale = roundForCurrency(Math.max(regular - off, 0), currency);
  return sale > 0 && sale < regular ? sale : null;
}

/** The lowest offer price for a product in a country (null = no live offer covers it). */
export function bestOfferPrice(
  offers: AutoOffer[], product: ProductScope, country: string, regular: number, currency: string
): OfferPrice | null {
  let best: OfferPrice | null = null;
  for (const offer of offers) {
    if (!offerCovers(offer, product)) continue;
    const price = computeOfferPrice(offer, country, regular, currency);
    if (price !== null && (!best || price < best.price)) best = { price, offer };
  }
  return best;
}

async function runOfferPriceSync(opts: { productIds?: string[] }): Promise<{ checked: number; updated: number; onSale: number }> {
  const offers = await loadAutoOffers();
  const products = await prisma.product.findMany({
    where: opts.productIds?.length ? { id: { in: opts.productIds } } : {},
    select: {
      id: true,
      brandId: true,
      productCategories: { select: { categoryId: true } },
      countryPrices: {
        select: { id: true, country: true, price: true, currency: true, discountPrice: true, manualDiscountPrice: true, autoDiscountId: true },
      },
    },
  });

  const updates: { id: string; data: { discountPrice: number | null; manualDiscountPrice: number | null; autoDiscountId: string | null } }[] = [];
  let checked = 0;
  let onSale = 0;

  for (const product of products) {
    const scope: ProductScope = {
      id: product.id,
      brandId: product.brandId,
      categoryIds: product.productCategories.map((c) => c.categoryId),
    };
    for (const row of product.countryPrices) {
      checked++;
      const regular = Number(row.price) || 0;
      // A sale price not set by an offer is the admin's own; keep it.
      const manualRaw = row.autoDiscountId ? row.manualDiscountPrice : row.discountPrice;
      const manual = manualRaw && manualRaw > 0 && manualRaw < regular ? Number(manualRaw) : null;
      const best = bestOfferPrice(offers, scope, row.country.toUpperCase(), regular, row.currency);

      const offerWins = !!best && (manual === null || best.price < manual);
      const next = {
        discountPrice: offerWins ? best!.price : manual,
        manualDiscountPrice: manual,
        autoDiscountId: offerWins ? best!.offer.id : null,
      };
      if (offerWins) onSale++;

      const changed =
        (row.discountPrice ?? null) !== next.discountPrice ||
        (row.manualDiscountPrice ?? null) !== next.manualDiscountPrice ||
        (row.autoDiscountId ?? null) !== next.autoDiscountId;
      if (changed) updates.push({ id: row.id, data: next });
    }
  }

  // Single-row writes (each is atomic in MongoDB), a few at a time. Batching them
  // into transactions made every overlapping sync abort with write conflicts
  // (P2034), failing the whole run; the sync is idempotent, so a row that loses
  // a race is simply retried.
  for (let i = 0; i < updates.length; i += WRITE_CONCURRENCY) {
    await Promise.all(
      updates.slice(i, i + WRITE_CONCURRENCY).map((u) =>
        withConflictRetry(() => prisma.countryPrice.update({ where: { id: u.id }, data: u.data }))
      )
    );
  }
  return { checked, updated: updates.length, onSale };
}

const WRITE_CONCURRENCY = 10;

async function withConflictRetry<T>(fn: () => Promise<T>, attempts = 4): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await fn();
    } catch (error) {
      const code = (error as { code?: string })?.code;
      if (code !== "P2034" || attempt >= attempts) throw error;
      await new Promise((r) => setTimeout(r, 50 * attempt + Math.random() * 100));
    }
  }
}

// One sync at a time per server: the cron job, discount saves and product saves
// all trigger one, and overlapping runs only fight over the same rows.
let syncQueue: Promise<unknown> = Promise.resolve();

/**
 * Brings CountryPrice sale prices in line with the live auto-apply offers.
 * Pass productIds to limit the work (e.g. after saving one product); omit for
 * the whole catalog. Idempotent: only rows that change are written. Runs are
 * queued, so concurrent callers never write at the same time.
 */
export function syncOfferPrices(opts: { productIds?: string[] } = {}): Promise<{ checked: number; updated: number; onSale: number }> {
  const run = syncQueue.then(() => runOfferPriceSync(opts));
  syncQueue = run.catch(() => undefined);
  return run;
}

/** productId → the auto-apply offer that sets its price in `country` (only products on such a sale). */
export async function offerSaleByProduct(productIds: string[], country: string): Promise<Map<string, string>> {
  const ids = productIds.filter((id) => /^[a-f0-9]{24}$/i.test(id));
  if (!ids.length) return new Map();
  const rows = await prisma.countryPrice.findMany({
    where: { productId: { in: ids }, country: country.toUpperCase(), autoDiscountId: { not: null } },
    select: { productId: true, autoDiscountId: true },
  });
  return new Map(rows.map((r) => [r.productId, r.autoDiscountId!]));
}

/** Product IDs whose price in `country` currently comes from an auto-apply offer. */
export async function productsOnOfferSale(productIds: string[], country: string): Promise<Set<string>> {
  return new Set((await offerSaleByProduct(productIds, country)).keys());
}
