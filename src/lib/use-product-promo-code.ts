"use client";

import { useEffect, useState } from "react";

// One fetch per country, shared by every product card on the page.
type Codes = Record<string, string>;
const resolved = new Map<string, Codes>();
const pending = new Map<string, Promise<Codes>>();

function loadCodes(country: string): Promise<Codes> {
  let p = pending.get(country);
  if (!p) {
    p = fetch(`/api/products/promo-codes?country=${encodeURIComponent(country)}`)
      .then((r) => (r.ok ? r.json() : { codes: {} }))
      .then((data: { codes?: Codes }) => {
        const codes = data.codes || {};
        resolved.set(country, codes);
        return codes;
      })
      .catch(() => {
        pending.delete(country); // allow a retry on the next mount
        return {};
      });
    pending.set(country, p);
  }
  return p;
}

/** The promo code advertised for this product in `country`, or null. Pass a null country to skip. */
export function useProductPromoCode(productId: string, country: string | null): string | null {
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

  return (country && resolved.get(country)?.[productId]) || null;
}
