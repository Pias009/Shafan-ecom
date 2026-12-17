"use client";

import { localInputToIso } from "@/lib/local-datetime";
import { useState, useEffect, useMemo } from "react";
import { useRouter } from "next/navigation";
import toast from "react-hot-toast";
import { X, Search, Check, Loader2, ChevronDown } from "lucide-react";
import { PopupBannerFields, popupBannerError } from "@/components/admin/PopupBannerFields";
import { couponMethodsLabel, PAYMENT_METHOD_LABELS } from "@/lib/coupon-math";

interface Category {
  id: string;
  name: string;
}

interface Product {
  id: string;
  name: string;
  sku?: string | null;
  brandId?: string | null;
}

interface Brand {
  id: string;
  name: string;
}

interface DiscountFormData {
  code: string;
  name: string;
  description: string;
  discountType: "PERCENTAGE" | "FIXED_AMOUNT" | "FREE_SHIPPING";
  value: number;
  maxLimitAmount?: number;
  /** Per-country inputs (strings while editing), each in that country's currency. */
  countryValues: Record<string, string>;
  countryMinOrders: Record<string, string>;
  countryMaxLimits: Record<string, string>;
  applyToAll: boolean;
  productIds: string[];
  categoryIds: string[];
  /** Whole brands. Individual products picked inside a brand go in productIds. */
  brandIds: string[];
  /** Checkout payment methods the code works with (empty = any). */
  paymentMethods: string[];
  countries: string[];
  minimumOrderValue?: number;
  startDate: string;
  endDate: string;
  maxUses?: number;
  active: boolean;
  usageType: "SINGLE_USE" | "MULTI_USE";
  maxUsesPerUser?: number;
  maxUsesPerOrder?: number;
  autoApply: boolean;
  showOnProductCard: boolean;
  popupEnabled: boolean;
  popupImage: string;
  popupAction: "COPY_CODE" | "LINK" | "NONE";
  popupLink: string;
}

type CountryAmounts = Record<string, number> | null | undefined;

interface DiscountFormProps {
  initialData?: Partial<Omit<DiscountFormData, "countryValues" | "countryMinOrders" | "countryMaxLimits">> & {
    id?: string;
    countryValues?: CountryAmounts;
    countryMinOrders?: CountryAmounts;
    countryMaxLimits?: CountryAmounts;
  };
  isEditing?: boolean;
}

const COUNTRIES = [
  { code: "AE", name: "United Arab Emirates", currency: "AED", step: "0.01" },
  { code: "KW", name: "Kuwait", currency: "KWD", step: "0.001" },
  { code: "BH", name: "Bahrain", currency: "BHD", step: "0.001" },
  { code: "SA", name: "Saudi Arabia", currency: "SAR", step: "0.01" },
  { code: "OM", name: "Oman", currency: "OMR", step: "0.001" },
  { code: "QA", name: "Qatar", currency: "QAR", step: "0.01" },
];

// One input per country, prefilled from the saved per-country value or, for
// coupons saved before per-country settings existed, the old single value.
function initCountryInputs(saved: CountryAmounts, fallback?: number | null): Record<string, string> {
  return Object.fromEntries(
    COUNTRIES.map((c) => {
      const v = saved?.[c.code] ?? (fallback ? fallback : null);
      return [c.code, v ? String(v) : ""];
    })
  );
}

export function DiscountForm({ initialData, isEditing = false }: DiscountFormProps) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  // Validation/save error shown next to the Create button, plus the field it's about.
  const [formError, setFormError] = useState<{ message: string; field?: string } | null>(null);

  const focusField = (field?: string) => {
    if (!field) return;
    requestAnimationFrame(() => {
      const el = document.querySelector<HTMLElement>(`[data-field="${field}"]`);
      if (!el) return;
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      const input = el.matches("input, select, textarea") ? el : el.querySelector<HTMLElement>("input:not([disabled]), select, textarea");
      input?.focus({ preventScroll: true });
    });
  };

  // The form is long and toasts appear at the top of the screen, so a failed check
  // used to look like a dead button. Show it by the button and jump to the field.
  const fail = (message: string, field?: string) => {
    setFormError({ message, field });
    toast.error(message);
    focusField(field);
  };
  const errorRing = (field: string) =>
    formError?.field === field ? " border-red-500 ring-2 ring-red-400" : "";
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loadingProducts, setLoadingProducts] = useState(false);
  const [loadingCategories, setLoadingCategories] = useState(false);
  const [searchProduct, setSearchProduct] = useState("");
  const [brands, setBrands] = useState<Brand[]>([]);
  const [loadingBrands, setLoadingBrands] = useState(false);
  const [searchBrand, setSearchBrand] = useState("");
  const [expandedBrandId, setExpandedBrandId] = useState<string | null>(null);

  const [form, setForm] = useState<DiscountFormData>({
    code: (initialData?.code || '') as string,
    name: initialData?.name || "",
    description: (initialData?.description || '') as string,
    discountType: (initialData?.discountType as any) || "PERCENTAGE",
    value: initialData?.value || 0,
    maxLimitAmount: initialData?.maxLimitAmount,
    countryValues: initCountryInputs(initialData?.countryValues, initialData?.value),
    countryMinOrders: initCountryInputs(initialData?.countryMinOrders, initialData?.minimumOrderValue),
    countryMaxLimits: initCountryInputs(initialData?.countryMaxLimits, initialData?.maxLimitAmount),
    applyToAll: initialData?.applyToAll || false,
    productIds: initialData?.productIds || [],
    categoryIds: initialData?.categoryIds || [],
    brandIds: initialData?.brandIds || [],
    paymentMethods: initialData?.paymentMethods || [],
    countries: initialData?.countries || COUNTRIES.map((c) => c.code),
    minimumOrderValue: initialData?.minimumOrderValue,
    startDate: initialData?.startDate || "",
    endDate: initialData?.endDate || "",
    maxUses: initialData?.maxUses || undefined,
    active: initialData?.active !== undefined ? initialData.active : true,
    usageType: initialData?.usageType || "MULTI_USE",
    maxUsesPerUser: initialData?.maxUsesPerUser || 1,
    maxUsesPerOrder: initialData?.maxUsesPerOrder || 1,
    autoApply: initialData?.autoApply || false,
    showOnProductCard: initialData?.showOnProductCard || false,
    popupEnabled: initialData?.popupEnabled || false,
    popupImage: initialData?.popupImage || "",
    popupAction: initialData?.popupAction || "COPY_CODE",
    popupLink: initialData?.popupLink || "",
  });

  // Fetch products - lightweight select endpoint
  useEffect(() => {
    const fetchProducts = async () => {
      setLoadingProducts(true);
      try {
        const res = await fetch("/api/products?select=name,id,sku");
        const data = await res.json();
        setProducts(data.products || []);
      } catch (error) {
        console.error("Error fetching products:", error);
      } finally {
        setLoadingProducts(false);
      }
    };

    const fetchCategories = async () => {
      setLoadingCategories(true);
      try {
        const res = await fetch("/api/admin/categories");
        const data = await res.json();
        setCategories(data || []);
      } catch (error) {
        console.error("Error fetching categories:", error);
      } finally {
        setLoadingCategories(false);
      }
    };

    const fetchBrands = async () => {
      setLoadingBrands(true);
      try {
        const res = await fetch("/api/admin/brands");
        const data = await res.json();
        setBrands(Array.isArray(data) ? data.map((b: any) => ({ id: b.id, name: b.name })) : []);
      } catch (error) {
        console.error("Error fetching brands:", error);
      } finally {
        setLoadingBrands(false);
      }
    };

    fetchProducts();
    fetchCategories();
    fetchBrands();
  }, []);

  const handleInputChange = (field: keyof DiscountFormData, value: any) => {
    setFormError(null);
    setForm((prev) => ({ ...prev, [field]: value }));
  };

  const handleAddProduct = (productId: string) => {
    if (!form.productIds.includes(productId)) {
      setForm((prev) => ({
        ...prev,
        productIds: [...prev.productIds, productId],
      }));
    }
    setSearchProduct("");
  };

  const handleRemoveProduct = (productId: string) => {
    setForm((prev) => ({
      ...prev,
      productIds: prev.productIds.filter((id) => id !== productId),
    }));
  };

  const handleCategoryToggle = (categoryId: string) => {
    setForm((prev) => ({
      ...prev,
      categoryIds: prev.categoryIds.includes(categoryId)
        ? prev.categoryIds.filter((id) => id !== categoryId)
        : [...prev.categoryIds, categoryId],
    }));
  };

  // Whole brand on/off. Turning it on drops that brand's individually picked
  // products (the brand already covers them).
  const handleBrandToggle = (brandId: string) => {
    setForm((prev) => {
      if (prev.brandIds.includes(brandId)) {
        return { ...prev, brandIds: prev.brandIds.filter((id) => id !== brandId) };
      }
      const brandProductIds = new Set(products.filter((p) => p.brandId === brandId).map((p) => p.id));
      return {
        ...prev,
        brandIds: [...prev.brandIds, brandId],
        productIds: prev.productIds.filter((id) => !brandProductIds.has(id)),
      };
    });
  };

  const handleBrandProductToggle = (productId: string) => {
    setForm((prev) => ({
      ...prev,
      productIds: prev.productIds.includes(productId)
        ? prev.productIds.filter((id) => id !== productId)
        : [...prev.productIds, productId],
    }));
  };

  const handleBrandProductsBulk = (brandId: string, select: boolean) => {
    const ids = products.filter((p) => p.brandId === brandId).map((p) => p.id);
    setForm((prev) => ({
      ...prev,
      productIds: select
        ? [...new Set([...prev.productIds, ...ids])]
        : prev.productIds.filter((id) => !ids.includes(id)),
    }));
  };

  const handleCountryToggle = (countryCode: string) => {
    setForm((prev) => ({
      ...prev,
      countries: prev.countries.includes(countryCode)
        ? prev.countries.filter((c) => c !== countryCode)
        : [...prev.countries, countryCode],
    }));
  };

  const handleSelectAllCountries = () => {
    if (form.countries.length === COUNTRIES.length) {
      setForm((prev) => ({ ...prev, countries: [] }));
    } else {
      setForm((prev) => ({
        ...prev,
        countries: COUNTRIES.map((c) => c.code),
      }));
    }
  };

  const availableProducts = useMemo(() => {
    if (!searchProduct.trim()) {
      return products.filter((p) => !form.productIds.includes(p.id));
    }
    const query = searchProduct.toLowerCase();
    return products.filter(
      (p) =>
        (p.name.toLowerCase().includes(query) || (p.sku && p.sku.toLowerCase().includes(query))) &&
        !form.productIds.includes(p.id)
    );
  }, [products, searchProduct, form.productIds]);

  const selectedProducts = products.filter((p) => form.productIds.includes(p.id));

  const productsByBrand = useMemo(() => {
    const map = new Map<string, Product[]>();
    for (const p of products) {
      if (!p.brandId) continue;
      const list = map.get(p.brandId) || [];
      list.push(p);
      map.set(p.brandId, list);
    }
    return map;
  }, [products]);

  const filteredBrands = useMemo(() => {
    const query = searchBrand.trim().toLowerCase();
    return brands.filter((b) => !query || b.name.toLowerCase().includes(query));
  }, [brands, searchBrand]);

  // Per-country maps hold only the countries that are on; the single legacy
  // fields become fallbacks (value = first country's value for list labels).
  const buildPayload = () => {
    const pick = (rec: Record<string, string>) =>
      Object.fromEntries(
        form.countries.filter((c) => Number(rec[c]) > 0).map((c) => [c, Number(rec[c])])
      );
    const countryValues = form.discountType === "FREE_SHIPPING" ? {} : pick(form.countryValues);
    const firstCountry = COUNTRIES.find((c) => form.countries.includes(c.code))?.code;
    return {
      ...form,
      startDate: localInputToIso(form.startDate),
      endDate: localInputToIso(form.endDate),
      value: firstCountry ? countryValues[firstCountry] || 0 : 0,
      countryValues,
      countryMinOrders: pick(form.countryMinOrders),
      countryMaxLimits: pick(form.countryMaxLimits),
      minimumOrderValue: null,
      maxLimitAmount: null,
    };
  };

  const [bulk, setBulk] = useState({ value: "", min: "", cap: "" });
  const applyBulk = () => {
    setForm((prev) => {
      const fill = (rec: Record<string, string>, v: string) =>
        v === "" ? rec : { ...rec, ...Object.fromEntries(prev.countries.map((c) => [c, v])) };
      return {
        ...prev,
        countryValues: fill(prev.countryValues, bulk.value),
        countryMinOrders: fill(prev.countryMinOrders, bulk.min),
        countryMaxLimits: fill(prev.countryMaxLimits, bulk.cap),
      };
    });
  };
  const setCountryInput = (field: "countryValues" | "countryMinOrders" | "countryMaxLimits", code: string, v: string) => {
    setFormError(null);
    setForm((prev) => ({ ...prev, [field]: { ...prev[field], [code]: v } }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);

    try {
      // Validation
      if (!form.name.trim()) {
        fail("Discount name is required", "name");
        return;
      }

      if (form.countries.length === 0) {
        fail("Turn on at least one country", "countries");
        return;
      }

      const enabledCountries = COUNTRIES.filter((c) => form.countries.includes(c.code));
      if (form.discountType !== "FREE_SHIPPING") {
        for (const c of enabledCountries) {
          const v = Number(form.countryValues[c.code]);
          if (!(v > 0)) {
            fail(`Enter the discount for ${c.name} (${c.currency}), or turn that country off`, `value-${c.code}`);
            return;
          }
          if (form.discountType === "PERCENTAGE" && v > 100) {
            fail(`${c.name}: percentage cannot exceed 100`, `value-${c.code}`);
            return;
          }
        }
      }

      if (
        !form.applyToAll &&
        form.productIds.length === 0 &&
        form.brandIds.length === 0 &&
        form.categoryIds.length === 0
      ) {
        fail("Tick \"Apply to all products\" or select the products, brands or categories this code is for", "scope");
        return;
      }

      const popupError = popupBannerError(form, !!form.code.trim());
      if (popupError) {
        fail(popupError, "popup");
        return;
      }

      const url = isEditing
        ? `/api/admin/promotional/discounts/${initialData?.id}`
        : `/api/admin/promotional/discounts`;

      const method = isEditing ? "PUT" : "POST";

      const res = await fetch(url, {
        method,
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(buildPayload()),
      });

      if (!res.ok) {
        const error = await res.json();
        throw new Error(error.error || "Failed to save discount");
      }

      toast.success(isEditing ? "Discount updated successfully" : "Discount created successfully");
      router.push("/ueadmin/discounts");
    } catch (error) {
      console.error("Error saving discount:", error);
      fail(error instanceof Error ? error.message : "Failed to save discount");
    } finally {
      setLoading(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-8">
      {/* Basic Info */}
      <div className="bg-white rounded-lg shadow p-6 space-y-4">
        <h2 className="text-lg font-semibold text-gray-900">Basic Information</h2>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">
              Discount Name *
            </label>
            <input
              type="text"
              value={form.name}
              data-field="name"
              onChange={(e) => handleInputChange("name", e.target.value)}
              className={`w-full px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500${errorRing("name")}`}
              placeholder="e.g., Summer Sale 2024"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">
              Coupon Code (Optional)
            </label>
            <input
              type="text"
              value={form.code}
              onChange={(e) => handleInputChange("code", e.target.value.toUpperCase())}
              className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              placeholder="e.g., SUMMER20"
            />
          </div>
        </div>

        <div>
          <label className="block text-sm font-medium text-gray-700 mb-2">
            Description
          </label>
          <textarea
            value={form.description}
            onChange={(e) => handleInputChange("description", e.target.value)}
            rows={3}
            className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
            placeholder="Discount description..."
          />
        </div>
      </div>

      {/* Discount Settings */}
      <div className="bg-white rounded-lg shadow p-6 space-y-4">
        <h2 className="text-lg font-semibold text-gray-900">Discount Settings</h2>

        <div className="max-w-xs">
          <label className="block text-sm font-medium text-gray-700 mb-2">Discount Type *</label>
          <select
            value={form.discountType}
            onChange={(e) => handleInputChange("discountType", e.target.value)}
            className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
          >
            <option value="PERCENTAGE">Percentage (%)</option>
            <option value="FIXED_AMOUNT">Fixed amount (per country currency)</option>
            <option value="FREE_SHIPPING">Free Shipping</option>
          </select>
        </div>

        {/* Per-country settings */}
        <div className="space-y-2" data-field="countries">
          <div className="flex items-center justify-between">
            <div>
              <span className="block text-sm font-semibold text-gray-900">Countries &amp; amounts</span>
              <span className="block text-xs text-gray-500">
                Set each country separately, in its own currency. Turn a country off to not offer the code there.
              </span>
            </div>
            <button type="button" onClick={handleSelectAllCountries} className="text-sm text-blue-600 hover:text-blue-800 shrink-0">
              {form.countries.length === COUNTRIES.length ? "Turn all off" : "Turn all on"}
            </button>
          </div>

          <div className="overflow-x-auto border border-gray-200 rounded-lg">
            <table className="w-full text-sm min-w-[640px]">
              <thead className="bg-gray-50 text-xs uppercase tracking-wide text-gray-500">
                <tr>
                  <th className="px-3 py-2 text-left font-semibold">Country</th>
                  {form.discountType !== "FREE_SHIPPING" && (
                    <th className="px-3 py-2 text-left font-semibold">
                      {form.discountType === "PERCENTAGE" ? "Discount (%) *" : "Amount off *"}
                    </th>
                  )}
                  <th className="px-3 py-2 text-left font-semibold">Min order (optional)</th>
                  {form.discountType !== "FREE_SHIPPING" && (
                    <th className="px-3 py-2 text-left font-semibold">Max discount (optional)</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {/* Fill-all helper */}
                <tr className="bg-blue-50/50">
                  <td className="px-3 py-2">
                    <button
                      type="button"
                      onClick={applyBulk}
                      className="text-xs font-semibold text-blue-700 hover:underline"
                      title="Copy these values into every country that is on"
                    >
                      Copy to all countries →
                    </button>
                  </td>
                  {form.discountType !== "FREE_SHIPPING" && (
                    <td className="px-3 py-2">
                      <input
                        type="number" min="0" step="any" value={bulk.value}
                        onChange={(e) => setBulk((b) => ({ ...b, value: e.target.value }))}
                        placeholder={form.discountType === "PERCENTAGE" ? "e.g. 15" : "same number for all"}
                        className="w-full px-2 py-1.5 border border-blue-200 rounded focus:outline-none focus:ring-1 focus:ring-blue-500 bg-white"
                      />
                    </td>
                  )}
                  <td className="px-3 py-2">
                    <input
                      type="number" min="0" step="any" value={bulk.min}
                      onChange={(e) => setBulk((b) => ({ ...b, min: e.target.value }))}
                      placeholder="—"
                      className="w-full px-2 py-1.5 border border-blue-200 rounded focus:outline-none focus:ring-1 focus:ring-blue-500 bg-white"
                    />
                  </td>
                  {form.discountType !== "FREE_SHIPPING" && (
                    <td className="px-3 py-2">
                      <input
                        type="number" min="0" step="any" value={bulk.cap}
                        onChange={(e) => setBulk((b) => ({ ...b, cap: e.target.value }))}
                        placeholder="—"
                        className="w-full px-2 py-1.5 border border-blue-200 rounded focus:outline-none focus:ring-1 focus:ring-blue-500 bg-white"
                      />
                    </td>
                  )}
                </tr>

                {COUNTRIES.map((c) => {
                  const on = form.countries.includes(c.code);
                  const cell = (field: "countryValues" | "countryMinOrders" | "countryMaxLimits", placeholder: string, suffix: string) => (
                    <td className="px-3 py-2">
                      <div className="flex items-center gap-1.5">
                        <input
                          type="number"
                          min="0"
                          step={field === "countryValues" && form.discountType === "PERCENTAGE" ? "1" : c.step}
                          max={field === "countryValues" && form.discountType === "PERCENTAGE" ? 100 : undefined}
                          disabled={!on}
                          value={form[field][c.code] ?? ""}
                          data-field={field === "countryValues" ? `value-${c.code}` : undefined}
                          onChange={(e) => setCountryInput(field, c.code, e.target.value)}
                          placeholder={placeholder}
                          className={`w-full px-2 py-1.5 border border-gray-300 rounded focus:outline-none focus:ring-1 focus:ring-blue-500 disabled:bg-gray-50 disabled:text-gray-300${field === "countryValues" ? errorRing(`value-${c.code}`) : ""}`}
                        />
                        <span className={`text-[11px] font-semibold w-8 shrink-0 ${on ? "text-gray-500" : "text-gray-300"}`}>{suffix}</span>
                      </div>
                    </td>
                  );
                  return (
                    <tr key={c.code} className={on ? "" : "bg-gray-50/70"}>
                      <td className="px-3 py-2">
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={on}
                            onChange={() => handleCountryToggle(c.code)}
                            className="w-4 h-4 text-blue-600 border-gray-300 rounded focus:ring-2 focus:ring-blue-500"
                          />
                          <span className={`font-medium ${on ? "text-gray-900" : "text-gray-400"}`}>{c.name}</span>
                        </label>
                      </td>
                      {form.discountType !== "FREE_SHIPPING" &&
                        cell("countryValues", form.discountType === "PERCENTAGE" ? "e.g. 15" : "e.g. 20", form.discountType === "PERCENTAGE" ? "%" : c.currency)}
                      {cell("countryMinOrders", "None", c.currency)}
                      {form.discountType !== "FREE_SHIPPING" && cell("countryMaxLimits", "No cap", c.currency)}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">
              Max Total Uses (Global)
            </label>
            <input
              type="number"
              min="1"
              value={form.maxUses ?? ""}
              onChange={(e) => handleInputChange("maxUses", e.target.value ? parseInt(e.target.value) : undefined)}
              className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
              placeholder="Unlimited"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">
              Usage Type
            </label>
            <select
              value={form.usageType}
              onChange={(e) => handleInputChange("usageType", e.target.value)}
              className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <option value="MULTI_USE">Multi Use (Per User)</option>
              <option value="SINGLE_USE">Single Use (Once Per User)</option>
            </select>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">
              Max Uses Per User
            </label>
            <input
              type="number"
              min="1"
              value={form.maxUsesPerUser ?? ""}
              onChange={(e) => handleInputChange("maxUsesPerUser", e.target.value ? parseInt(e.target.value) : 1)}
              className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">
              Max Uses Per Order
            </label>
            <input
              type="number"
              min="1"
              value={form.maxUsesPerOrder ?? ""}
              onChange={(e) => handleInputChange("maxUsesPerOrder", e.target.value ? parseInt(e.target.value) : 1)}
              className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
        </div>
      </div>

      {/* Payment methods */}
      <div className="bg-white rounded-lg shadow p-6 space-y-4">
        <div>
          <h2 className="text-lg font-semibold text-gray-900">Payment Methods</h2>
          <p className="text-sm text-gray-500">
            Make this a payment-method offer, e.g. a code that only works with Tabby or Tamara. Leave all unticked to allow every method.
          </p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {Object.entries(PAYMENT_METHOD_LABELS).map(([key, label]) => {
            const on = form.paymentMethods.includes(key);
            return (
              <label
                key={key}
                className={`flex items-center gap-3 px-4 py-3 rounded-lg border cursor-pointer transition ${
                  on ? "border-blue-600 bg-blue-50" : "border-gray-200 hover:border-gray-300"
                }`}
              >
                <input
                  type="checkbox"
                  checked={on}
                  onChange={() =>
                    setForm((prev) => ({
                      ...prev,
                      paymentMethods: on ? prev.paymentMethods.filter((m) => m !== key) : [...prev.paymentMethods, key],
                    }))
                  }
                  className="w-4 h-4 text-blue-600 border-gray-300 rounded focus:ring-2 focus:ring-blue-500"
                />
                <span className="text-sm font-medium text-gray-800">{label}</span>
              </label>
            );
          })}
        </div>
        <p className="text-xs text-gray-500">
          {form.paymentMethods.length === 0
            ? "Works with every payment method."
            : `Only works when the customer pays with ${couponMethodsLabel(form.paymentMethods)}. Checkout shows this and won't let them use it with another method.`}
        </p>
      </div>

      {/* Date Settings */}
      <div className="bg-white rounded-lg shadow p-6 space-y-4">
        <h2 className="text-lg font-semibold text-gray-900">Validity Period</h2>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">
              Start Date (Optional)
            </label>
            <input
              type="datetime-local"
              value={form.startDate}
              onChange={(e) => handleInputChange("startDate", e.target.value)}
              className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">
              End Date (Optional)
            </label>
            <input
              type="datetime-local"
              value={form.endDate}
              onChange={(e) => handleInputChange("endDate", e.target.value)}
              className="w-full px-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
        </div>
      </div>

      {/* Product Selection */}
      <div data-field="scope" className={`bg-white rounded-lg shadow p-6 space-y-4${errorRing("scope")}`}>
        <h2 className="text-lg font-semibold text-gray-900">Products</h2>

        <label className="flex items-center gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={form.applyToAll}
            onChange={(e) => handleInputChange("applyToAll", e.target.checked)}
            className="w-4 h-4 text-blue-600 border-gray-300 rounded focus:ring-2 focus:ring-blue-500"
          />
          <span className="text-sm text-gray-700">Apply to all products</span>
        </label>
        {!form.applyToAll && (
          <p className="text-xs text-gray-500">
            The code only discounts the products, brands and categories you select below. Other items in the cart are charged full price.
          </p>
        )}

        {!form.applyToAll && (
          <div className="space-y-4">
            {/* Search Bar with Local Filter */}
            <div className="relative">
              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                  <input
                    type="text"
                    placeholder="Search products to filter list below..."
                    value={searchProduct}
                    onChange={(e) => setSearchProduct(e.target.value)}
                    className="w-full pl-10 pr-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                {loadingProducts && <Loader2 size={20} className="animate-spin text-gray-400" />}
              </div>
            </div>

            {/* Selection Summary */}
            {selectedProducts.length > 0 && (
              <div className="bg-blue-50 border border-blue-200 rounded-lg p-4 space-y-2">
                <label className="text-sm font-semibold text-blue-800">
                  Selected Products ({selectedProducts.length})
                </label>
                <div className="flex flex-wrap gap-2">
                  {selectedProducts.map((product) => (
                    <div
                      key={product.id}
                      className="bg-blue-500 text-white px-3 py-1 rounded-full flex items-center gap-2 text-xs font-medium"
                    >
                      <span className="truncate max-w-[200px]">{product.name}</span>
                      <button
                        type="button"
                        onClick={() => handleRemoveProduct(product.id)}
                        className="hover:text-blue-200"
                      >
                        <X size={14} />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Product Multi-Select Grid */}
            <div className="border border-gray-200 rounded-lg max-h-80 overflow-y-auto">
              {loadingProducts ? (
                <div className="p-8 text-center">
                  <Loader2 size={24} className="animate-spin mx-auto text-gray-400 mb-2" />
                  <p className="text-sm text-gray-500">Loading products...</p>
                </div>
              ) : availableProducts.length === 0 ? (
                <div className="p-8 text-center">
                  <p className="text-sm text-gray-500">
                    {searchProduct ? `No products match "${searchProduct}"` : 'No products available'}
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-1 p-2">
                  {availableProducts.map((product) => {
                    const isSelected = form.productIds.includes(product.id);
                    return (
                      <button
                        key={product.id}
                        type="button"
                        onClick={() => isSelected ? handleRemoveProduct(product.id) : handleAddProduct(product.id)}
                        className={`flex items-center gap-2 px-3 py-2.5 rounded-lg text-left transition-all ${
                          isSelected 
                            ? 'bg-blue-600 text-white hover:bg-blue-700' 
                            : 'bg-white hover:bg-gray-50 border border-gray-200'
                        }`}
                      >
                        <div className={`w-5 h-5 rounded flex items-center justify-center shrink-0 ${
                          isSelected ? 'bg-white/20' : 'bg-gray-100'
                        }`}>
                          {isSelected && <Check size={14} />}
                        </div>
                        <span className="text-sm font-medium truncate">{product.name}</span>
                        {product.sku && (
                          <span className={`text-[10px] truncate ${isSelected ? 'text-white/60' : 'text-gray-400'}`}>
                            SKU: {product.sku}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {availableProducts.length > 0 && (
              <p className="text-xs text-gray-500 text-center">
                Showing {availableProducts.length} of {products.length} products
                {searchProduct && ` matching "${searchProduct}"`}
              </p>
            )}
          </div>
        )}
      </div>

      {/* Brand Selection */}
      {!form.applyToAll && (
        <div className="bg-white rounded-lg shadow p-6 space-y-4">
          <div>
            <h2 className="text-lg font-semibold text-gray-900">Brands</h2>
            <p className="text-sm text-gray-500">
              Give this code to a whole brand (including products added later), or open a brand and pick only some of its products.
            </p>
          </div>

          {/* Selected brands summary */}
          {(() => {
            const chips = brands
              .map((brand) => {
                const brandProducts = productsByBrand.get(brand.id) || [];
                const picked = brandProducts.filter((p) => form.productIds.includes(p.id)).length;
                if (form.brandIds.includes(brand.id)) return { brand, label: "Entire brand" };
                if (picked > 0) return { brand, label: `${picked} of ${brandProducts.length} products` };
                return null;
              })
              .filter(Boolean) as { brand: Brand; label: string }[];
            if (chips.length === 0) return null;
            return (
              <div className="bg-blue-50 border border-blue-200 rounded-lg p-4 space-y-2">
                <span className="text-sm font-semibold text-blue-800">Selected Brands ({chips.length})</span>
                <div className="flex flex-wrap gap-2">
                  {chips.map(({ brand, label }) => (
                    <button
                      key={brand.id}
                      type="button"
                      onClick={() => setExpandedBrandId(brand.id)}
                      className="bg-blue-500 text-white px-3 py-1 rounded-full text-xs font-medium hover:bg-blue-600"
                    >
                      {brand.name} · {label}
                    </button>
                  ))}
                </div>
              </div>
            );
          })()}

          <div className="relative">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              type="text"
              placeholder="Search brands..."
              value={searchBrand}
              onChange={(e) => setSearchBrand(e.target.value)}
              className="w-full pl-10 pr-4 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          <div className="border border-gray-200 rounded-lg max-h-[28rem] overflow-y-auto divide-y divide-gray-100">
            {loadingBrands || loadingProducts ? (
              <div className="p-8 text-center">
                <Loader2 size={24} className="animate-spin mx-auto text-gray-400 mb-2" />
                <p className="text-sm text-gray-500">Loading brands...</p>
              </div>
            ) : filteredBrands.length === 0 ? (
              <p className="p-8 text-center text-sm text-gray-500">
                {searchBrand ? `No brands match "${searchBrand}"` : "No brands available"}
              </p>
            ) : (
              filteredBrands.map((brand) => {
                const brandProducts = productsByBrand.get(brand.id) || [];
                const wholeBrand = form.brandIds.includes(brand.id);
                const picked = brandProducts.filter((p) => form.productIds.includes(p.id)).length;
                const expanded = expandedBrandId === brand.id;
                return (
                  <div key={brand.id}>
                    <button
                      type="button"
                      onClick={() => setExpandedBrandId(expanded ? null : brand.id)}
                      className="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-gray-50"
                    >
                      <ChevronDown
                        size={16}
                        className={`shrink-0 text-gray-400 transition-transform ${expanded ? "" : "-rotate-90"}`}
                      />
                      <span className="text-sm font-semibold text-gray-900 flex-1 truncate">{brand.name}</span>
                      <span className="text-xs text-gray-400 shrink-0">{brandProducts.length} products</span>
                      {wholeBrand ? (
                        <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-blue-600 text-white shrink-0">
                          Entire brand
                        </span>
                      ) : picked > 0 ? (
                        <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-blue-100 text-blue-700 shrink-0">
                          {picked} selected
                        </span>
                      ) : null}
                    </button>

                    {expanded && (
                      <div className="px-4 pb-4 pt-1 space-y-3 bg-gray-50/60">
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={wholeBrand}
                            onChange={() => handleBrandToggle(brand.id)}
                            className="w-4 h-4 text-blue-600 border-gray-300 rounded focus:ring-2 focus:ring-blue-500"
                          />
                          <span className="text-sm text-gray-800">
                            Entire brand <span className="text-gray-400">— every product of {brand.name}, including new ones</span>
                          </span>
                        </label>

                        {!wholeBrand && (
                          brandProducts.length === 0 ? (
                            <p className="text-xs text-gray-500">This brand has no active products.</p>
                          ) : (
                            <>
                              <div className="flex items-center justify-between">
                                <span className="text-xs font-medium text-gray-600">
                                  Or pick products ({picked}/{brandProducts.length})
                                </span>
                                <div className="flex gap-3 text-xs">
                                  <button
                                    type="button"
                                    onClick={() => handleBrandProductsBulk(brand.id, true)}
                                    className="text-blue-600 hover:underline"
                                  >
                                    Select all
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleBrandProductsBulk(brand.id, false)}
                                    className="text-gray-500 hover:underline"
                                  >
                                    Clear
                                  </button>
                                </div>
                              </div>
                              <div className="grid grid-cols-1 md:grid-cols-2 gap-1 max-h-60 overflow-y-auto">
                                {brandProducts.map((product) => {
                                  const isSelected = form.productIds.includes(product.id);
                                  return (
                                    <button
                                      key={product.id}
                                      type="button"
                                      onClick={() => handleBrandProductToggle(product.id)}
                                      className={`flex items-center gap-2 px-3 py-2 rounded-lg text-left transition-all ${
                                        isSelected
                                          ? "bg-blue-600 text-white hover:bg-blue-700"
                                          : "bg-white hover:bg-gray-50 border border-gray-200"
                                      }`}
                                    >
                                      <div
                                        className={`w-5 h-5 rounded flex items-center justify-center shrink-0 ${
                                          isSelected ? "bg-white/20" : "bg-gray-100"
                                        }`}
                                      >
                                        {isSelected && <Check size={14} />}
                                      </div>
                                      <span className="text-sm font-medium truncate">{product.name}</span>
                                    </button>
                                  );
                                })}
                              </div>
                            </>
                          )
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* Category Selection */}
      {!form.applyToAll && (
      <div className="bg-white rounded-lg shadow p-6 space-y-4">
        <h2 className="text-lg font-semibold text-gray-900">Categories</h2>
        <p className="text-sm text-gray-500">Select categories this discount applies to</p>

        {loadingCategories ? (
          <div className="flex items-center gap-2 text-gray-500 py-4">
            <Loader2 className="w-5 h-5 animate-spin" />
            <span>Loading categories...</span>
          </div>
        ) : (
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
            {categories.map((category) => {
              const isSelected = form.categoryIds.includes(category.id);
              return (
                <button
                  key={category.id}
                  type="button"
                  onClick={() => handleCategoryToggle(category.id)}
                  className={`flex items-center gap-2 px-4 py-3 rounded-xl border text-left transition-all ${
                    isSelected
                      ? "bg-blue-600 border-blue-600 text-white shadow-lg shadow-blue-200"
                      : "bg-white border-gray-200 text-gray-700 hover:border-blue-300 hover:bg-blue-50"
                  }`}
                >
                  <div className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 ${
                    isSelected ? "bg-white/20" : "bg-gray-100"
                  }`}>
                    {isSelected && <Check size={14} />}
                  </div>
                  <span className="text-sm font-bold truncate">{category.name}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>
      )}

      {/* Popup Banner */}
      <div data-field="popup" className={formError?.field === "popup" ? "rounded-lg ring-2 ring-red-400" : undefined}>
      <PopupBannerFields
        value={{
          popupEnabled: form.popupEnabled,
          popupImage: form.popupImage,
          popupAction: form.popupAction,
          popupLink: form.popupLink,
        }}
        onChange={(patch) => setForm((prev) => ({ ...prev, ...patch }))}
        couponCode={form.code}
      />
      </div>

      {/* Status */}
      <div className="bg-white rounded-lg shadow p-6 space-y-4">
        <h2 className="text-lg font-semibold text-gray-900">Status</h2>

        <label className="flex items-center gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={form.active}
            onChange={(e) => handleInputChange("active", e.target.checked)}
            className="w-4 h-4 text-blue-600 border-gray-300 rounded focus:ring-2 focus:ring-blue-500"
          />
          <span className="text-sm text-gray-700">
            Publish now (set as ACTIVE)
          </span>
        </label>

        <label className="flex items-start gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={form.autoApply}
            onChange={(e) => {
              setFormError(null);
              setForm((prev) => ({
                ...prev,
                autoApply: e.target.checked,
                // A sale price and a card code are exclusive: card codes never change prices.
                showOnProductCard: e.target.checked ? false : prev.showOnProductCard,
              }));
            }}
            className="mt-0.5 w-4 h-4 text-blue-600 border-gray-300 rounded focus:ring-2 focus:ring-blue-500"
          />
          <span className="text-sm text-gray-700">
            <strong>Auto-apply as sale price</strong> (no code needed)
            <span className="block text-xs text-gray-500">
              Every product this discount covers shows its regular price crossed out and the discounted price, in every
              currency, and customers pay the sale price. Updates automatically when the discount starts, ends, changes or
              is deleted. Percentage and fixed-amount discounts only. Discounts with a <strong>minimum order</strong> can&apos;t
              be auto-applied and stay codes. Coupon codes won&apos;t stack on top of these sale prices.
            </span>
          </span>
        </label>

        <div className="flex items-start justify-between gap-4 pt-4 border-t border-gray-100">
          <div className="text-sm text-gray-700">
            <strong>Show code on product cards</strong>
            <span className="block text-xs text-gray-500">
              Puts {form.code ? <code className="font-mono font-semibold text-gray-700">{form.code.toUpperCase()}</code> : "this code"} as
              a tag on the cards of every product it covers
              {form.applyToAll ? " (all products, since it applies to the whole store)" : ""}. A product covered by several
              codes shows them all. Only shown while the code is active, in date and in the customer&apos;s country.
              The tag only advertises the code: product prices don&apos;t change, and customers enter the code at
              checkout. Turning this on turns off <strong>Auto-apply as sale price</strong>. Products already on an
              auto-apply sale price don&apos;t show the tag, because codes don&apos;t stack on them.
            </span>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={form.showOnProductCard}
            aria-label="Show code on product cards"
            disabled={!form.code}
            onClick={() => {
              setFormError(null);
              setForm((prev) => ({
                ...prev,
                showOnProductCard: !prev.showOnProductCard,
                autoApply: !prev.showOnProductCard ? false : prev.autoApply,
              }));
            }}
            className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 ${
              form.showOnProductCard && form.code ? "bg-blue-600" : "bg-gray-300"
            }`}
          >
            <span
              className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                form.showOnProductCard && form.code ? "translate-x-5" : "translate-x-0.5"
              }`}
            />
          </button>
        </div>
        {!form.code && (
          <p className="text-xs text-gray-400 -mt-2">Add a coupon code above to show it on product cards.</p>
        )}
      </div>

      {/* Submit */}
      {formError && (
        <div role="alert" className="flex items-start justify-between gap-3 rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-800">
          <span>
            <strong className="font-semibold">Can&apos;t save yet:</strong> {formError.message}
          </span>
          {formError.field && (
            <button type="button" onClick={() => focusField(formError.field)} className="shrink-0 font-semibold underline underline-offset-2">
              Show me
            </button>
          )}
        </div>
      )}
      <div className="flex gap-4 justify-end">
        <button
          type="button"
          onClick={() => router.back()}
          className="px-6 py-2 text-gray-700 bg-gray-200 rounded-lg hover:bg-gray-300"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={loading}
          className="px-6 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {loading ? "Saving..." : isEditing ? "Update Discount" : "Create Discount"}
        </button>
      </div>
    </form>
  );
}
