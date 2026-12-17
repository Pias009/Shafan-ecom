import ProductsClient from "./ProductsClient";
import { getProductsPageData } from "@/lib/products";
import { getStoreCode } from "@/lib/server/store-utils";
import { Suspense } from "react";

export const revalidate = 600;

function getCountryCodeFromStore(storeCode: string | null): string {
  const map: Record<string, string> = {
    'UAE': 'AE', 'KUWAIT': 'KW', 'SAUDI': 'SA', 'SA': 'SA',
    'BAHRAIN': 'BH', 'OMAN': 'OM', 'QATAR': 'QA'
  };
  return storeCode ? (map[storeCode.toUpperCase()] || 'AE') : 'AE';
}

function getPriceFromCountryPrices(countryPrices: any[], countryCode: string) {
  if (!countryPrices || countryPrices.length === 0) return null;
  const cp = countryPrices.find(c => c.country === countryCode && c.active !== false);
  return cp ? (cp.price ?? cp.priceCents ?? null) : null;
}

export default async function ProductsPage({
  searchParams,
}: {
  searchParams: Promise<{ category?: string; brand?: string; q?: string; page?: string; sort?: string; trending?: string }>;
}) {
  const [storeCode, params] = await Promise.all([
    getStoreCode(),
    searchParams
  ]);
  
  const page = Math.max(1, parseInt(params.page || '1', 10) || 1);
  const isTrending = params.trending === 'true';

  const category = params.category;
  const brand = params.brand;
  const sort = params.sort;

  // Load the whole catalog regardless of category/brand: ProductsClient filters it
  // locally, so changing a filter never swaps in a narrower list from the server.
  // Cached (see getProductsPageData): the catalog doesn't depend on the country.
  const { products, filterOptions } = await getProductsPageData(page, isTrending);

  const countryCode = getCountryCodeFromStore(storeCode);
  
  const transformed = products.map((p: any) => {
    // Try to get country-specific price first
    const countryPrice = getPriceFromCountryPrices(p.countryPrices, countryCode);
    
    const originalPrice = countryPrice || p.regularPrice || p.price || 0;
    const currentPrice = countryPrice || p.salePrice || originalPrice;
    
    return {
      ...p,
      price: currentPrice,
      priceCents: currentPrice,
      unitPrice: currentPrice,
      regularPrice: originalPrice,
      regularPriceCents: originalPrice,
      discountPrice: currentPrice < originalPrice ? originalPrice : undefined,
      brandName: p.brandName || p.brand?.name || "Generic",
      categoryName: p.categoryName || p.category?.name || "General",
      categories: p.categories || [],
      imageUrl: p.imageUrl || p.mainImage,
      images: p.images || []
    };
  });

  return <ProductsClient
    initialProducts={transformed}
    category={category}
    brand={brand}
    sort={sort}
    filterOptions={filterOptions}
    isTrending={isTrending}
  />;
}
