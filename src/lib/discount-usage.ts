import { prisma } from "@/lib/prisma";
import { emailKey } from "@/lib/email-key";

export type CustomerIdentity = {
  userId?: string | null;
  email?: string | null;
  /** Every other address tied to this checkout (account, billing, shipping). */
  emails?: (string | null | undefined)[];
};

// How many times this customer has redeemed a discount. Guest checkouts record
// usage with only an email, so match on userId OR any of the customer's emails —
// by normalised inbox (Gmail dots / +tags) and, for rows saved before emailKey
// existed, by the raw address. Otherwise a "once per customer" coupon could be
// reused as a guest or with john.doe+2@gmail.com.
export async function countCustomerDiscountUses(discountId: string, who: CustomerIdentity): Promise<number> {
  const raw = [who.email, ...(who.emails || [])]
    .map((e) => (e || "").trim())
    .filter(Boolean);
  const keys = Array.from(new Set(raw.map(emailKey).filter((k): k is string => Boolean(k))));

  const or: any[] = [];
  if (who.userId) or.push({ userId: who.userId });
  if (keys.length) or.push({ emailKey: { in: keys } });
  for (const email of new Set(raw.map((e) => e.toLowerCase()))) {
    or.push({ email: { equals: email, mode: "insensitive" } });
  }
  if (or.length === 0) return 0;
  return prisma.discountUsage.count({ where: { discountId, OR: or } });
}

// Per-customer limit check shared by cart validation and order creation.
export async function customerUsageError(
  discount: { id: string; usageType?: string | null; maxUsesPerUser?: number | null },
  who: CustomerIdentity
): Promise<string | null> {
  const used = await countCustomerDiscountUses(discount.id, who);
  if (discount.maxUsesPerUser && used >= discount.maxUsesPerUser) {
    return discount.maxUsesPerUser === 1
      ? "You have already used this code"
      : `You can only use this code ${discount.maxUsesPerUser} times`;
  }
  if ((discount.usageType || "MULTI_USE") === "SINGLE_USE" && used > 0) {
    return "This code can only be used once per customer";
  }
  return null;
}
