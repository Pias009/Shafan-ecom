"use client";

import { useEffect, useState } from "react";

// Live "sale price from offers" panel for the product add/edit forms.
// Asks /api/admin/products/offer-preview which auto-apply offer covers this
// product (by product, brand or category) and what each currency's sale price
// is. Saving the product applies it; this panel only previews.

type Row = {
  country: string;
  regular: number;
  sale: number | null;
  percentOff: number;
  offer: { id: string; code: string | null; name: string } | null;
};

const THREE_DECIMALS = new Set(["KWD", "BHD", "OMR"]);
const fmt = (n: number, currency: string) =>
  `${currency} ${n.toFixed(THREE_DECIMALS.has(currency) ? 3 : 2)}`;

export function OfferPricePreview({
  productId,
  brandName,
  categoryIds,
  countryPrices,
}: {
  productId?: string;
  brandName?: string;
  categoryIds?: string[];
  countryPrices: { country: string; price: number | string; currency?: string }[];
}) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [liveOffers, setLiveOffers] = useState(0);
  const [loading, setLoading] = useState(false);

  const prices = countryPrices
    .map((cp) => ({ country: cp.country, price: Number(cp.price) || 0, currency: cp.currency || "" }))
    .filter((cp) => cp.price > 0);
  const key = JSON.stringify({ productId, brandName, categoryIds, prices });

  useEffect(() => {
    if (prices.length === 0) {
      setRows([]);
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      setLoading(true);
      fetch("/api/admin/products/offer-preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ productId, brandName, categoryIds, prices }),
        signal: controller.signal,
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (!data) return;
          setRows(data.offers || []);
          setLiveOffers(data.liveOfferCount || 0);
        })
        .catch(() => {})
        .finally(() => setLoading(false));
    }, 500);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
    // `key` captures every input that changes the preview.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const onSale = (rows || []).filter((r) => r.sale !== null);

  return (
    <div className="mt-4 rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4" aria-live="polite">
      <div className="mb-2 flex items-center justify-between gap-2">
        <p className="text-[10px] font-black uppercase tracking-widest text-emerald-800">Sale price from offers (auto)</p>
        {loading && <span className="text-[10px] font-bold text-emerald-700">Checking...</span>}
      </div>

      {prices.length === 0 ? (
        <p className="text-xs text-black/60">Enter prices above to see any offer price.</p>
      ) : onSale.length === 0 ? (
        <p className="text-xs text-black/60">
          No sale price. {liveOffers === 0 ? "No discount has \"Auto-apply\" ticked right now." : "No auto-apply offer covers this product's brand, categories or the product itself."}{" "}
          Tick <strong>Auto-apply</strong> on a discount (Discounts &amp; coupons) to put its products on sale automatically, in every currency.
        </p>
      ) : (
        <ul className="space-y-1.5">
          {onSale.map((r) => {
            const currency = prices.find((p) => p.country === r.country)?.currency || "";
            return (
              <li key={r.country} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-white px-3 py-2 text-xs">
                <span className="w-7 font-black text-black">{r.country}</span>
                <span className="text-black/40 line-through">{fmt(r.regular, currency)}</span>
                <span className="font-black text-emerald-700">{fmt(r.sale!, currency)}</span>
                <span className="rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-black text-white">-{r.percentOff}%</span>
                <span className="text-black/50">
                  from {r.offer?.code ? <strong className="font-mono">{r.offer.code}</strong> : null} {r.offer?.name}
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {onSale.length > 0 && (
        <p className="mt-2 text-[10px] text-black/50">
          Shown on the store as regular price crossed out plus the sale price, and charged at checkout. It updates automatically when the offer changes, starts or ends.
        </p>
      )}
    </div>
  );
}
