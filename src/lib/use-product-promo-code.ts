"use client";

import { useEffect, useState } from "react";

// One fetch per country, shared by every product card on the page.
type PromoData = { codes: Record<string, string[]>; all: string[]; onSale: Set<string> };
const EMPTY: PromoData = { codes: {}, all: [], onSale: new Set() };
const NONE: string[] = [];
const resolved = new Map<string, PromoData>();
const pending = new Map<string, Promise<PromoData>>();

function loadCodes(country: string): Promise<PromoData> {
  let p = pending.get(country);
  if (!p) {
    p = fetch(`/api/products/promo-codes?country=${encodeURIComponent(country)}`)
      .then((r) => (r.ok ? r.json() : {}))
      .then((data: { codes?: Record<string, string[]>; all?: string[]; onSale?: string[] }) => {
        const value: PromoData = { codes: data.codes || {}, all: data.all || [], onSale: new Set(data.onSale || []) };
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

/** Promo codes advertised for this product in `country` (product-specific first). Pass a null country to skip. */
export function useProductPromoCodes(productId: string, country: string | null): string[] {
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
  // Already on an auto-apply sale price: codes are refused at checkout, so advertise none.
  if (!data || data.onSale.has(productId)) return NONE;
  const own = data.codes[productId] || NONE;
  if (!data.all.length) return own;
  return [...new Set([...own, ...data.all])];
}
