"use client";

import { useMemo, useState, useEffect, useRef, useCallback } from "react";
import { ProductCard } from "@/components/ProductCard";
import { ProductQuickViewModal } from "@/components/ProductQuickViewModal";
import { useCartStore } from "@/lib/cart-store";
import toast from "react-hot-toast";
import { motion, AnimatePresence } from "framer-motion";
import { Filter, X, Flame, Search, ArrowRight, ChevronUp } from "lucide-react";
import { Price } from "@/components/Price";
import { useRouter } from "next/navigation";
import { useSearchParams } from "next/navigation";
import { useLanguageStore } from "@/lib/language-store";
import { translations } from "@/lib/translations";
import { useCountryStore, useCountryStoreReady } from "@/lib/country-store";
import { trackAddToCart } from "@/lib/datalayer";
import { getDisplayPrice, hasValidPrice, resolveProductPrice } from "@/lib/product-utils";

const MAINTAINED_CATEGORIES = ["Skin Care", "Makeup", "Fragrances", "Hair Care", "Body Care"];

export default function ProductsClient({
  initialProducts,
  category,
  subcategory,
  brand: initialBrand,
  sort,
  isRoutinesPage = false,
  filterOptions,
  isTrending = false,
}: {
  initialProducts: any[],
  category?: string,
  subcategory?: string,
  brand?: string,
  sort?: string,
  isRoutinesPage?: boolean,
  filterOptions?: {
    categories: string[];
    subCategories: string[];
    brands: string[];
    skinTones: string[];
    skinConcerns: string[];
  },
  isTrending?: boolean,
}) {
  const [products, setProducts] = useState<any[]>(initialProducts);
  const [brand, setBrand] = useState(initialBrand || "All");
  const [selectedCategory, setSelectedCategory] = useState(category || "All");
  const [selectedSubCategory, setSelectedSubCategory] = useState(subcategory || "All");
  const [selectedSkinTone, setSelectedSkinTone] = useState("All");
  const [selectedSkinConcern, setSelectedSkinConcern] = useState("All");
  const [maxPrice, setMaxPrice] = useState(100000);
  const [sortOrder, setSortOrder] = useState(sort || "newest");
  const [quickView, setQuickView] = useState<any>(null);
  const [showFilters, setShowFilters] = useState(false);
  const [searchInput, setSearchInput] = useState("");
  const [expandedCategories, setExpandedCategories] = useState<Set<string>>(new Set());
  const router = useRouter();
  const searchParams = useSearchParams();
  const isRoutines = isRoutinesPage;
  const [hydrated, setHydrated] = useState(false);
  // Last query string this component wrote, so its own URL updates aren't re-applied as navigation
  const lastWrittenSearch = useRef<string | null>(null);

  const { addItem, hasAddress } = useCartStore();
  const { currentLanguage } = useLanguageStore();
  const isAr = currentLanguage?.code === "ar";
  const t = translations[currentLanguage.code as keyof typeof translations];
  const { selectedCountry } = useCountryStore();
  const countryReady = useCountryStoreReady();

  // Sync products when initialProducts change (from server-side navigation)
  useEffect(() => {
    if (initialProducts) setProducts(initialProducts);
  }, [initialProducts]);

  useEffect(() => {
    setHydrated(true);
  }, []);

  // The URL is the source of truth for filters on mount and on navigation (navbar links,
  // search overlay, back/forward). Params missing from the URL reset to their defaults, so
  // a filter or search from an earlier visit can't linger and hide every product.
  useEffect(() => {
    if (!searchParams) return;
    if (searchParams.toString() === lastWrittenSearch.current) return;

    const urlMaxPrice = Number(searchParams.get("maxPrice"));
    setBrand(searchParams.get("brand") || initialBrand || "All");
    setSelectedCategory(searchParams.get("category") || category || "All");
    setSelectedSubCategory(searchParams.get("subcategory") || subcategory || "All");
    setSelectedSkinTone(searchParams.get("skinTone") || "All");
    setSelectedSkinConcern(searchParams.get("concern") || "All");
    setMaxPrice(urlMaxPrice > 0 ? urlMaxPrice : 100000);
    setSortOrder(searchParams.get("sort") || sort || "newest");
    setSearchInput(searchParams.get("q") || "");
  }, [searchParams, initialBrand, category, subcategory, sort]);

  // Filtering is fully client-side, so update the URL without a server round-trip.
  // router.replace re-rendered the page and raced with quick filter clicks.
  const writeSearch = useCallback((params: URLSearchParams) => {
    const search = params.toString();
    lastWrittenSearch.current = search;
    window.history.replaceState(null, "", search ? `?${search}` : window.location.pathname);
  }, []);

  // Sync immediate filters to URL
  useEffect(() => {
    if (!hydrated) return;
    
    const params = new URLSearchParams(window.location.search);
    let changed = false;

    // Immediate filters
    const syncImmediate = (key: string, value: string, defaultValue: string) => {
      if (value && value !== defaultValue) {
        if (params.get(key) !== value) {
          params.set(key, value);
          changed = true;
        }
      } else if (params.has(key)) {
        params.delete(key);
        changed = true;
      }
    };

    syncImmediate("brand", brand, "All");
    syncImmediate("category", selectedCategory, "All");
    syncImmediate("subcategory", selectedSubCategory, "All");
    syncImmediate("skinTone", selectedSkinTone, "All");
    syncImmediate("concern", selectedSkinConcern, "All");
    syncImmediate("sort", sortOrder, "newest");

    if (changed) writeSearch(params);
  }, [brand, selectedCategory, selectedSubCategory, selectedSkinTone, selectedSkinConcern, sortOrder, writeSearch, hydrated]);

  // Sync debounced filters (search, price) to URL
  useEffect(() => {
    if (!hydrated) return;
    
    const timer = setTimeout(() => {
      const params = new URLSearchParams(window.location.search);
      let changed = false;

      if (searchInput) {
        if (params.get("q") !== searchInput) {
          params.set("q", searchInput);
          changed = true;
        }
      } else if (params.has("q")) {
        params.delete("q");
        changed = true;
      }

      if (maxPrice < 100000) {
        if (params.get("maxPrice") !== maxPrice.toString()) {
          params.set("maxPrice", maxPrice.toString());
          changed = true;
        }
      } else if (params.has("maxPrice")) {
        params.delete("maxPrice");
        changed = true;
      }

      if (changed) writeSearch(params);
    }, 400);

    return () => clearTimeout(timer);
  }, [searchInput, maxPrice, writeSearch, hydrated]);



  const brands = useMemo(() => {
    if (filterOptions?.brands) {
      return ["All", ...[...filterOptions.brands].sort()];
    }
    const set = new Set(products.map(p => p.brandName).filter(Boolean));
    return ["All", ...Array.from(set).sort()];
  }, [products, filterOptions]);

  // Category tabs with Makeup and Fragrances support
  const CATEGORY_TABS = [
    { label: "All", category: "All" },
    { label: "Routine", category: "Routine" },
    { label: "Skincare", category: "Skin Care" },
    { label: "Makeup", category: "Makeup" },
    { label: "Fragrances", category: "Fragrances" },
    { label: "Hair care", category: "Hair Care" },
    { label: "Body care", category: "Body Care" },
  ];

  const categoriesList = useMemo(() => {
    const available = filterOptions?.categories || Array.from(new Set(products.map(p => p.categoryName).filter(Boolean)));
    const maintained = MAINTAINED_CATEGORIES.filter(c => available.includes(c));
    const others = available.filter(c => !MAINTAINED_CATEGORIES.includes(c) && c !== "Routine");
    return ["All", ...maintained, ...others];
  }, [products, filterOptions]);

  const subCategories = useMemo(() => {
    if (filterOptions?.subCategories) {
      return ['All', ...[...filterOptions.subCategories].sort()];
    }
    const filteredProducts = (selectedCategory === "All" || selectedCategory === t.product.all)
      ? products 
      : products.filter(p => p.categoryName && p.categoryName.toLowerCase() === selectedCategory.toLowerCase());
    const set = new Set(filteredProducts.map(p => p.subCategoryName).filter(Boolean));
    return ['All', ...Array.from(set).sort()];
  }, [products, selectedCategory, t.product.all, filterOptions]);

  const skinTones = useMemo(() => {
    if (filterOptions?.skinTones) {
      return ['All', ...[...filterOptions.skinTones].sort()];
    }
    const filteredProducts = (selectedCategory === "All" || selectedCategory === t.product.all)
      ? products 
      : products.filter(p => p.categoryName && p.categoryName.toLowerCase() === selectedCategory.toLowerCase());
    const skinToneSet = new Set<string>();
    filteredProducts.forEach(p => {
      if (p.skinTones && p.skinTones.length > 0) {
        p.skinTones.forEach((st: any) => {
          const name = typeof st === 'string' ? st : st.name;
          if (name) skinToneSet.add(name);
        });
      }
    });
    return ['All', ...Array.from(skinToneSet).sort()];
  }, [products, selectedCategory, t.product.all, filterOptions]);

  const skinConcernsList = useMemo(() => {
    if (filterOptions?.skinConcerns) {
      return ['All', ...[...filterOptions.skinConcerns].sort()];
    }
    const filteredProducts = (selectedCategory === "All" || selectedCategory === t.product.all)
      ? products 
      : products.filter(p => p.categoryName && p.categoryName.toLowerCase() === selectedCategory.toLowerCase());
    const concernSet = new Set<string>();
    filteredProducts.forEach(p => {
      if (p.skinConcerns && p.skinConcerns.length > 0) {
        p.skinConcerns.forEach((sc: any) => {
          const name = typeof sc === 'string' ? sc : sc.name;
          if (name) concernSet.add(name);
        });
      }
    });
    return ['All', ...Array.from(concernSet).sort()];
  }, [products, selectedCategory, t.product.all, filterOptions]);

  const filtered = useMemo(() => {
    const filtered = products.filter((p) => {
      // Same gate as ProductCard (which renders nothing otherwise), so section counts and
      // the empty state match what's actually on screen.
      if (countryReady && !(hasValidPrice(p, selectedCountry) && resolveProductPrice(p, selectedCountry).available)) {
        return false;
      }
      const price = p.discountPrice ?? p.price ?? 0;
      const matchesSearch = !searchInput || 
        p.name.toLowerCase().includes(searchInput.toLowerCase()) ||
        (p.brandName || '').toLowerCase().includes(searchInput.toLowerCase()) ||
        (p.categoryName || '').toLowerCase().includes(searchInput.toLowerCase()) ||
        (p.subCategoryName || '').toLowerCase().includes(searchInput.toLowerCase());
      const matchesBrand = brand === "All" || brand === t.product.all || (p.brandName || '').toLowerCase() === brand.toLowerCase();
      const matchesPrice = price <= maxPrice;
      const matchesCategory = selectedCategory === "All" || selectedCategory === t.product.all ||
        (selectedCategory === "Routine" && p.routine) ||
        (p.categories && p.categories.some((c: string) => c.toLowerCase() === selectedCategory.toLowerCase())) ||
        (p.categoryName && p.categoryName.toLowerCase() === selectedCategory.toLowerCase());
      const matchesSubCategory = selectedSubCategory === 'All' || (p.subCategoryName && p.subCategoryName.toLowerCase() === selectedSubCategory.toLowerCase());
      const matchesSkinTone = selectedSkinTone === 'All' || 
        (p.skinTones && p.skinTones.some((st: any) => {
          const toneName = typeof st === 'string' ? st : st.name;
          return toneName && toneName.toLowerCase() === selectedSkinTone.toLowerCase();
        }));
      const matchesSkinConcern = selectedSkinConcern === 'All' || 
        (p.skinConcerns && p.skinConcerns.some((sc: any) => {
          const concernName = typeof sc === 'string' ? sc : sc.name;
          return concernName && concernName.toLowerCase() === selectedSkinConcern.toLowerCase();
        }));
      
      return matchesSearch && matchesBrand && matchesPrice && matchesCategory && matchesSubCategory && matchesSkinTone && matchesSkinConcern;
    });

    const sorted = [...filtered].sort((a, b) => {
      if (sortOrder === 'newest') {
        return (b.createdAt || 0) - (a.createdAt || 0);
      }
      if (sortOrder === 'sale') {
        const aHasSale = a.discountPrice ? 1 : 0;
        const bHasSale = b.discountPrice ? 1 : 0;
        return bHasSale - aHasSale;
      }
      if (sortOrder === 'price-low') {
        return (a.price || 0) - (b.price || 0);
      }
      if (sortOrder === 'price-high') {
        return (b.price || 0) - (a.price || 0);
      }
      if (sortOrder === 'rating') {
        return (b.averageRating || 0) - (a.averageRating || 0);
      }
      return 0;
    });

return sorted;
  }, [searchInput, brand, maxPrice, products, t.product.all, selectedCategory, selectedSubCategory, selectedSkinTone, selectedSkinConcern, sortOrder, countryReady, selectedCountry]);


  function addToCart(product: any) {
    const cartItem = {
      id: product.id,
      name: product.name,
      brand: product.brandName,
      category: product.categoryName,
      price: product.price,
      discountPrice: product.salePrice || undefined,
      imageUrl: product.imageUrl,
      countryPrices: product.countryPrices,
    };
    addItem(cartItem, 1);
    
    const { price: eventPrice, currency: eventCurrency } = getDisplayPrice(product, selectedCountry);
    trackAddToCart({
      id: product.id,
      name: product.name,
      price: eventPrice || product.price,
      currency: eventCurrency,
      category: product.categoryName,
      brand: product.brandName,
      quantity: 1,
      sku: product.sku || undefined,
    });
    
    toast.success(`${product.name} added`);
  }

  async function orderNow(product: any) {
    if (!hasAddress) {
      toast.error(t.cart.addressRequired, { duration: 3000 });
      router.push("/account/address?redirect=/products");
      return;
    }

    const tid = toast.loading(t.cart.creatingOrder);
    try {
      const countryPrice = product.countryPrices?.find((cp: any) =>
        cp.country.toUpperCase() === selectedCountry.toUpperCase()
      );
      const unitPrice = countryPrice && Number(countryPrice.price) > 0
        ? Number(countryPrice.price)
        : (product.discountPrice ?? product.price);

      let billing = null;
      let shipping = null;

      try {
        const addressRes = await fetch("/api/account/address");
        if (addressRes.ok) {
          const addressData = await addressRes.json();
          if (addressData) {
            billing = addressData;
            shipping = addressData;
          }
        }
      } catch {}

      if (!billing) {
        const guestStr = localStorage.getItem('guest_address');
        if (guestStr) {
          try {
            const guestData = JSON.parse(guestStr);
            billing = guestData;
            shipping = guestData;
          } catch {}
        }
      }

      if (!billing) {
        toast.error("Please provide your shipping address", { id: tid });
        router.push("/account/address?redirect=/products");
        return;
      }

      const res = await fetch("/api/create-order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ 
          items: [{ 
            productId: product.id, 
            quantity: 1,
            unitPrice,
            price: unitPrice
          }],
          country: selectedCountry,
          billing,
          shipping
        }),
      });
      const data = await res.json();
      if (data.pendingCheckoutId) {
        toast.success("Redirecting...", { id: tid });
        router.push(`/checkout/payment/${data.pendingCheckoutId}`);
      } else {
        throw new Error(data.error || "Failed");
      }
    } catch (err: any) {
      toast.error(err.message, { id: tid });
      addToCart(product);
      router.push("/cart");
    }
  }

  return (
    <div className="min-h-screen bg-transparent text-gray-900 selection:bg-[#890754] selection:text-white">
      <div className="max-w-[1536px] mx-auto px-3 sm:px-4 md:px-6 pt-12 sm:pt-14 md:pt-16 pb-16">
        {isTrending && (
          <div className="mb-4 sm:mb-6">
            <div className="inline-flex items-center gap-1.5 glass-panel rounded-full px-2.5 py-1 sm:px-3 sm:py-1.5 mb-2 w-fit">
              <Flame className="text-orange-500 fill-orange-400 w-3 h-3 sm:w-3.5 sm:h-3.5" />
              <span className="text-[10px] sm:text-[11px] font-black uppercase tracking-widest text-black/60">Trending Now</span>
              <Flame className="text-red-500 fill-red-400 w-3 h-3 sm:w-3.5 sm:h-3.5" />
            </div>
            <h1 className="font-serif text-2xl sm:text-3xl md:text-4xl text-gray-900 font-medium tracking-tight">Most Loved Products</h1>
            <p className="text-gray-600 mt-1 text-xs sm:text-sm max-w-xl font-medium">Discover our customers' absolute favorites that everyone's raving about.</p>
          </div>
        )}

        {/* Top Prominent Search Bar — Fills upper section gap */}
        <div className="w-full max-w-2xl mx-auto mb-3 sm:mb-4">
          <div className="relative flex items-center">
            <Search className="absolute start-4 w-4 h-4 text-gray-400 pointer-events-none" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder={isAr ? "ابحث عن منتج، ماركة، أو قسم..." : "Search products, brands, categories..."}
              className="w-full h-10 sm:h-11 ps-10 pe-24 bg-white/95 backdrop-blur-md rounded-full border border-slate-200/90 text-xs sm:text-sm text-gray-900 placeholder:text-gray-400 shadow-2xs focus:ring-2 focus:ring-[#890754]/20 focus:border-[#890754] outline-none transition-all"
            />
            <div className="absolute end-2 flex items-center gap-1.5">
              {searchInput && (
                <button
                  type="button"
                  onClick={() => setSearchInput("")}
                  className="w-5 h-5 rounded-full bg-gray-100 hover:bg-gray-200 text-gray-500 flex items-center justify-center transition-colors"
                  aria-label="Clear search"
                >
                  <X size={12} />
                </button>
              )}
              <span className="px-2 py-0.5 rounded-full bg-pink-50 text-[#890754] text-[10px] font-bold shrink-0">
                {filtered.length} {isAr ? "منتج" : "items"}
              </span>
            </div>
          </div>
        </div>

        {/* Category Filter Ribbon & Compact Filter Toggle */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5 mb-4 sm:mb-6 pb-2">
          {/* Category Pills (Horizontal smooth scroll on mobile, wrap on desktop) */}
          <div className="flex items-center gap-1.5 sm:gap-2 overflow-x-auto scrollbar-none py-1 px-0.5 flex-1 min-w-0">
            {CATEGORY_TABS.map((tab) => {
              const isSelected = selectedCategory === tab.category;
              return (
                <button
                  key={tab.label}
                  onClick={() => {
                    setSelectedCategory(tab.category);
                    setSelectedSubCategory("All");
                  }}
                  className={`px-4 sm:px-5 py-2 sm:py-2.5 rounded-full text-[11px] sm:text-xs font-bold uppercase tracking-wider transition-all active:scale-95 whitespace-nowrap shrink-0 ${
                    isSelected
                      ? "bg-gradient-to-r from-[#540434] via-[#750648] to-[#890754] text-white shadow-sm shadow-[#890754]/25 border border-pink-400/30 scale-[1.02]"
                      : "bg-white/95 text-slate-700 hover:text-[#540434] hover:bg-pink-50/70 border border-slate-200/80 hover:border-pink-200 shadow-2xs font-semibold"
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {/* Compact Filter Toggle */}
          <button
            onClick={() => setShowFilters(!showFilters)}
            className={`self-end sm:self-auto inline-flex items-center gap-1.5 px-4 py-2 sm:py-2.5 rounded-full text-[11px] sm:text-xs font-bold uppercase tracking-wider transition-all active:scale-95 shadow-2xs shrink-0 border whitespace-nowrap ${
              showFilters
                ? "bg-slate-900 text-white border-slate-900 shadow-sm"
                : "bg-white text-slate-700 border-slate-200 hover:bg-slate-50 hover:text-slate-900"
            }`}
          >
            {showFilters ? <X size={13} /> : <Filter size={13} />}
            <span>{showFilters ? t.product.hideFilters : t.product.showFilters}</span>
          </button>
        </div>

        <AnimatePresence>
          {showFilters && (
            <motion.div
              initial={{ opacity: 0, y: -20, height: 0 }}
              animate={{ opacity: 1, y: 0, height: "auto" }}
              exit={{ opacity: 0, y: -20, height: 0 }}
              className="overflow-hidden mb-12"
            >
              <div className="bg-white rounded-[2rem] p-4 md:p-5 grid grid-cols-2 md:grid-cols-3 lg:grid-cols-7 gap-3 md:gap-4 items-stretch shadow-xl border border-pink-100">
                <div className="col-span-2 md:col-span-3 lg:col-span-1">
                  <label className="block text-[9px] font-black uppercase tracking-widest text-[#890754]/80 mb-2 px-2">
                    {t.product.search}
                  </label>
                  <input
                    type="text"
                    value={searchInput}
                    onChange={(e) => setSearchInput(e.target.value)}
                    placeholder={t.product.search + "…"}
                    className="h-10 md:h-11 w-full bg-gray-50 border border-gray-200 rounded-xl px-4 text-gray-900 font-body text-xs focus:ring-2 focus:ring-[#890754] outline-none placeholder:text-gray-400"
                  />
                </div>

                <div>
                  <label className="block text-[9px] font-black uppercase tracking-widest text-[#890754]/80 mb-2 px-2">
                    {t.product.brand}
                  </label>
                  <select
                    value={brand}
                    onChange={(e) => setBrand(e.target.value)}
                    className="h-10 md:h-11 w-full bg-gray-50 border border-gray-200 rounded-xl px-3 text-gray-900 font-body text-xs focus:ring-2 focus:ring-[#890754] outline-none cursor-pointer appearance-none shadow-sm"
                  >
                    {brands.map(b => <option key={b} value={b}>{b === "All" ? t.product.all : b}</option>)}
                  </select>
                </div>

                <div>
                  <label className="block text-[9px] font-black uppercase tracking-widest text-[#890754]/80 mb-2 px-2">
                    Category
                  </label>
                  <select
                    value={selectedCategory}
                    onChange={(e) => {
                      setSelectedCategory(e.target.value);
                      setSelectedSubCategory('All');
                    }}
                    className="h-10 md:h-11 w-full bg-gray-50 border border-gray-200 rounded-xl px-3 text-gray-900 font-body text-xs focus:ring-2 focus:ring-[#890754] outline-none cursor-pointer appearance-none shadow-sm"
                  >
                    {categoriesList.map((c: string) => <option key={c} value={c}>{c === "All" ? t.product.all : c}</option>)}
                  </select>
                </div>

                <div>
                  <label className="block text-[9px] font-black uppercase tracking-widest text-[#890754]/80 mb-2 px-2">
                    Subcategory
                  </label>
                  <select
                    value={selectedSubCategory}
                    onChange={(e) => setSelectedSubCategory(e.target.value)}
                    className="h-10 md:h-11 w-full bg-gray-50 border border-gray-200 rounded-xl px-3 text-gray-900 font-body text-xs focus:ring-2 focus:ring-[#890754] outline-none cursor-pointer appearance-none shadow-sm"
                  >
                    {subCategories.map(sc => <option key={sc} value={sc}>{sc}</option>)}
                  </select>
                </div>

                <div>
                  <label className="block text-[9px] font-black uppercase tracking-widest text-[#890754]/80 mb-2 px-2">
                    Skin Tone
                  </label>
                  <select
                    value={selectedSkinTone}
                    onChange={(e) => setSelectedSkinTone(e.target.value)}
                    className="h-10 md:h-11 w-full bg-gray-50 border border-gray-200 rounded-xl px-3 text-gray-900 font-body text-xs focus:ring-2 focus:ring-[#890754] outline-none cursor-pointer appearance-none shadow-sm"
                  >
                    {skinTones.map(st => <option key={st} value={st}>{st}</option>)}
                  </select>
                </div>

                <div>
                  <label className="block text-[9px] font-black uppercase tracking-widest text-[#890754]/80 mb-2 px-2">
                    Skin Concern
                  </label>
                  <select
                    value={selectedSkinConcern}
                    onChange={(e) => setSelectedSkinConcern(e.target.value)}
                    className="h-10 md:h-11 w-full bg-gray-50 border border-gray-200 rounded-xl px-3 text-gray-900 font-body text-xs focus:ring-2 focus:ring-[#890754] outline-none cursor-pointer appearance-none shadow-sm"
                  >
                    {skinConcernsList.map(sc => <option key={sc} value={sc}>{sc}</option>)}
                  </select>
                </div>

                <div>
                  <label className="block text-[9px] font-black uppercase tracking-widest text-[#890754]/80 mb-2 px-2">
                    Sort By
                  </label>
                  <select
                    value={sortOrder}
                    onChange={(e) => setSortOrder(e.target.value)}
                    className="h-10 md:h-11 w-full bg-gray-50 border border-gray-200 rounded-xl px-3 text-gray-900 font-body text-xs focus:ring-2 focus:ring-[#890754] outline-none cursor-pointer appearance-none shadow-sm"
                  >
                    <option value="newest">Newest First</option>
                    <option value="sale">On Sale</option>
                    <option value="price-low">Price: Low to High</option>
                    <option value="price-high">Price: High to Low</option>
                    <option value="rating">Top Rated</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[9px] font-black uppercase tracking-widest text-[#890754]/80 mb-2 px-2">
                    Max Price
                  </label>
                  <div className="h-10 md:h-11 flex items-center px-3 bg-gray-50 border border-gray-200 rounded-xl shadow-sm">
                    <Price amount={maxPrice} className="text-[11px] font-black mr-3 text-[#890754]" />
                    <input
                      type="range"
                      min="0"
                      max="100000"
                      step="100"
                      value={maxPrice}
                      onChange={(e) => setMaxPrice(Number(e.target.value))}
                      className="flex-1 h-1.5 bg-black/10 rounded-lg appearance-none cursor-pointer accent-[#890754]"
                    />
                  </div>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

          <div className="mt-4 sm:mt-6 md:mt-8 space-y-8 md:space-y-16">
            {(() => {
              const routineProducts = filtered.filter(p => p.routine);
              const isRoutineOnly = selectedCategory === "Routine";
              const sections = isRoutineOnly
                ? [{ label: "Routine", products: routineProducts }]
                : [
                    ...(routineProducts.length > 0 ? [{ label: "Routine", products: routineProducts }] : []),
                    ...categoriesList.filter(cat => cat !== "All" && cat !== t.product.all).map(cat => ({
                      label: cat,
                      products: filtered.filter(p =>
                        (p.categoryName && p.categoryName.toLowerCase() === cat.toLowerCase()) ||
                        (p.categories && Array.isArray(p.categories) && p.categories.some((c: string) => c.toLowerCase() === cat.toLowerCase()))
                      ),
                    })),
                  ];

              return sections.map(({ label, products: productsInCat }) => {
                if (productsInCat.length === 0) return null;

                const isExpanded = expandedCategories.has(label);
                const displayProducts = isExpanded ? productsInCat : productsInCat.slice(0, 15);
                const hasMore = productsInCat.length > 15;

                return (
                  <section key={label}>
                    <div className="flex items-center justify-between gap-3 md:gap-6 mb-6 md:mb-10 border-b border-[#890754]/20 pb-4 md:pb-6">
                      <div className="flex min-w-0 items-center gap-3 md:gap-6">
                        <h2 className="font-serif text-3xl md:text-5xl font-medium tracking-tight text-[#890754] uppercase drop-shadow-sm">{label}</h2>
                        <div className="h-px flex-1 bg-[#890754]/20 hidden md:block" />
                        <span suppressHydrationWarning className="font-body text-[9px] md:text-xs font-black text-[#890754]/70 tracking-[0.2em] uppercase hidden md:inline">
                          {productsInCat.length} {t.product.items}
                        </span>
                      </div>

                      {hasMore && (
                        <button
                          onClick={() => {
                            setExpandedCategories(prev => {
                              const next = new Set(prev);
                              if (next.has(label)) {
                                next.delete(label);
                              } else {
                                next.add(label);
                              }
                              return next;
                            });
                          }}
                          aria-expanded={isExpanded}
                          className="see-all-cta see-all-cta--light inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-[10px] md:text-xs font-black uppercase tracking-widest text-[#890754] hover:text-[#540434] underline underline-offset-4 transition-colors"
                        >
                          <span>{isExpanded ? 'Show Less' : 'See All'}</span>
                          {isExpanded ? <ChevronUp className="h-3.5 w-3.5" aria-hidden /> : <ArrowRight className="h-3.5 w-3.5" aria-hidden />}
                        </button>
                      )}
                    </div>

                    <div className="grid gap-x-3 md:gap-x-8 gap-y-6 md:gap-y-12 grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
                      {displayProducts.map((product, idx) => (
                        <motion.div
                          key={product.id}
                          initial={{ opacity: 0, y: 30 }}
                          whileInView={{ opacity: 1, y: 0 }}
                          transition={{ duration: 0.5, delay: idx % 4 * 0.1 }}
                          viewport={{ once: true }}
                        >
                          <ProductCard
                            product={product}
                            priority={idx < 8}
                            onQuickView={(p) => {
                              setQuickView(p);
                            }}
                            onAddToCart={(p) => addToCart(p)}
                            onOrderNow={(p) => orderNow(p)}
                          />
                        </motion.div>
                      ))}
                    </div>
                  </section>
                );
              });
            })()}
          </div>

        {filtered.length === 0 && (
          <div className="py-32 text-center">
            {isRoutines ? (
              <>
                <div className="text-6xl mb-6 opacity-30">✨</div>
                <p className="font-serif text-3xl md:text-4xl text-[#890754] font-medium tracking-tight drop-shadow-sm">Curated Routines Coming Soon</p>
                <p className="text-gray-600 mt-2 font-medium">We're curating the best skincare routines for you</p>
                <button 
                    onClick={() => window.location.href = '/products'} 
                    className="mt-6 text-[#890754] hover:text-[#540434] underline font-bold underline-offset-4 text-sm tracking-wider uppercase"
                >
                    Browse all products
                </button>
              </>
            ) : (
              <>
                <div className="text-6xl mb-6 opacity-30">🔍</div>
                <p className="font-serif text-3xl md:text-4xl text-[#890754] font-medium tracking-tight drop-shadow-sm">{t.product.noProducts}</p>
                <p className="text-gray-600 mt-2 font-medium">{t.product.tryAdjusting}</p>
                <button 
                    onClick={() => { 
                      setSearchInput(""); 
                      setBrand("All"); 
                      setSelectedCategory("All");
                      setSelectedSubCategory('All');
                      setSelectedSkinTone('All');
                      setSelectedSkinConcern('All');
                      setMaxPrice(100000);
                    }} 
                    className="mt-6 text-[#890754] hover:text-[#540434] underline font-bold underline-offset-4 text-sm tracking-wider uppercase"
                >
                    {t.product.resetFilters}
                </button>
              </>
            )}
          </div>
        )}

      </div>

      <ProductQuickViewModal
        product={quickView}
        onClose={() => setQuickView(null)}
        onAddToCart={(p) => addToCart(p)}
        onOrderNow={(p) => orderNow(p)}
        onMoreDetails={(productId) => { setQuickView(null); window.location.href = `/products/${productId}`; }}
      />
    </div>
  );
}
