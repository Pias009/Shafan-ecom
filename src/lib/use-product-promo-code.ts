"use client";

import { useEffect, useState } from "react";

// One fetch per country, shared by every product card on the page.
type PromoData = { codes: Record<string, string[]>; all: string[]; onSale: Set<string>; applied: Record<string, string> };
const EMPTY: PromoData = { codes: {}, all: [], onSale: new Set(), applied: {} };
const NONE: string[] = [];

export interface ProductPromo {
  /** Codes to enter at checkout (product-specific first). */
  codes: string[];
  /** Code of the auto-apply offer that already lowered this product's price, if it's shown on cards. */
  applied: string | null;
}
const NO_PROMO: ProductPromo = { codes: NONE, applied: null };
const resolved = new Map<string, PromoData>();
const pending = new Map<string, Promise<PromoData>>();

function loadCodes(country: string): Promise<PromoData> {
  let p = pending.get(country);
  if (!p) {
    p = fetch(`/api/products/promo-codes?country=${encodeURIComponent(country)}`)
      .then((r) => (r.ok ? r.json() : {}))
      .then((data: { codes?: Record<string, string[]>; all?: string[]; onSale?: string[]; applied?: Record<string, string> }) => {
        const value: PromoData = {
          codes: data.codes || {},
          all: data.all || [],
          onSale: new Set(data.onSale || []),
          applied: data.applied || {},
        };
        resolved.set(country, value);
        return value;
      })
      .catch(() => {
        pending.delete(country); // allow a retry on the next mount
        return EMPTY;
      });
    pending.set(country, p);
  }
  return p;
}

/** Promo codes for this product's card in `country`. Pass a null country to skip. */
export function useProductPromoCodes(productId: string, country: string | null): ProductPromo {
  // Bumped when the shared fetch lands, to re-render with the cached codes.
  const [, setLoaded] = useState(0);

  useEffect(() => {
    if (!country || resolved.has(country)) return;
    let alive = true;
    loadCodes(country).then(() => alive && setLoaded((n) => n + 1));
    return () => {
      alive = false;
    };
  }, [country]);

  const data = country ? resolved.get(country) : undefined;
  if (!data) return NO_PROMO;
  const applied = data.applied[productId] || null;
  // Already on an auto-apply sale price: codes are refused at checkout, so advertise none.
  if (applied || data.onSale.has(productId)) return applied ? { codes: NONE, applied } : NO_PROMO;
  const own = data.codes[productId] || NONE;
  return { codes: data.all.length ? [...new Set([...own, ...data.all])] : own, applied: null };
}
