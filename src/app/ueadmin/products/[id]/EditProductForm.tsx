"use client";

import { OfferPricePreview } from "../_components/OfferPricePreview";
import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Save, Loader2, ArrowLeft, Image as ImageIcon, Tag, Package, X, Globe, Box, Hash, Search, Store, Plus, Scale, ChevronDown, Sparkles, Truck } from 'lucide-react';
import { motion } from 'framer-motion';
import toast from 'react-hot-toast';
import Link from 'next/link';
import { parseCommaSeparatedPriceInput, formatPriceForAdmin } from '@/lib/money';
import { RichTextEditor } from '@/components/RichTextEditor';
import {
  mergeBrandNames,
  OFFICIAL_CATEGORIES,
  OFFICIAL_SUBCATEGORIES,
  OFFICIAL_SKIN_TYPES,
  OFFICIAL_SKIN_CONCERNS,
} from '@/lib/product-taxonomy';

interface EditProductFormProps {
  product: any;
  categories: { id: string; name: string }[];
  subCategories: { id: string; name: string; categoryId: string; category: { name: string } }[];
  skinTones: { id: string; name: string; hexColor: string | null }[];
  skinConcerns: { id: string; name: string }[];
  brands: { name: string }[];
  offerSections?: { id: string; title: string }[];
}

export function EditProductForm({ product: initialProduct, categories, subCategories, skinTones, skinConcerns, brands, offerSections = [] }: EditProductFormProps) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [showAddBrand, setShowAddBrand] = useState(false);
  const [newBrandName, setNewBrandName] = useState("");
  const [activeDescTab, setActiveDescTab] = useState<'short' | 'benefits' | 'ingredients' | 'howToUse'>('short');
  
  // Merge official brands with props brands, deduplicating
  const mergedBrands = mergeBrandNames(brands.map(b => b.name));
  const [availableBrands, setAvailableBrands] = useState(mergedBrands);
  
  // Ensure numeric fields are properly converted to numbers
  // Initialize all supported country prices
  const supportedCountries = [
    { code: 'AE', currency: 'AED' },
    { code: 'SA', currency: 'SAR' },
    { code: 'KW', currency: 'KWD' },
    { code: 'BH', currency: 'BHD' },
    { code: 'OM', currency: 'OMR' },
    { code: 'QA', currency: 'QAR' }
  ];

  const initialCountryPrices = initialProduct.countryPrices || [];
  const fullCountryPrices = supportedCountries.map(sc => {
    const existing = initialCountryPrices.find((cp: any) => cp.country === sc.code);
    return existing || { country: sc.code, price: 0, currency: sc.currency, active: true };
  });

  // Dual warehouse stock extraction from store inventories
  const inventories = initialProduct.allInventories || initialProduct.storeInventories || [];
  const uaeInv = inventories.find((inv: any) => inv.store?.code === 'UAE');
  const kuwInv = inventories.find((inv: any) => inv.store?.code === 'KUW' || inv.store?.code === 'KUWAIT');
  const initialDubaiStock = uaeInv?.quantity ?? (initialProduct.store?.code === 'UAE' ? (initialProduct.stockQuantity || 0) : 0);
  const initialKuwaitStock = kuwInv?.quantity ?? (initialProduct.store?.code === 'KUW' || initialProduct.store?.code === 'KUWAIT' ? (initialProduct.stockQuantity || 0) : 0);

  const normalizedProduct = {
    ...initialProduct,
    slug: initialProduct.slug || '',
    price: Number(initialProduct.price) || 0,
    discountPrice: Number(initialProduct.discountPrice) || 0,
    stockQuantity: (initialDubaiStock + initialKuwaitStock) > 0 ? (initialDubaiStock + initialKuwaitStock) : (Number(initialProduct.stockQuantity) || 0),
    dubaiStock: initialDubaiStock,
    kuwaitStock: initialKuwaitStock,
    hot: !!initialProduct.hot,
    trending: !!initialProduct.trending,
    clearanceSale: !!initialProduct.clearanceSale,
    promotion: !!initialProduct.promotion,
    offerSectionIds: initialProduct.offerSectionIds || [],
    categoryIds: initialProduct.categories?.map((c: any) => c.id) || [],
    subCategoryIds: initialProduct.subCategory?.id ? [initialProduct.subCategory.id] : [],
    skinToneIds: initialProduct.skinTones?.map((s: any) => s.id) || [],
    skinConcernIds: initialProduct.skinConcerns?.map((sc: any) => sc.id) || [],
    brandName: initialProduct.brand?.name || '',
    weight: initialProduct.weight || 0,
    weightUnit: initialProduct.weightUnit || 'kg',
    deliveryCharge: initialProduct.deliveryFeeOption !== 'FREE',
    vatCharge: initialProduct.vatOption !== 'EXEMPT',
    countryPrices: fullCountryPrices,
  };
  
  const [product, setProduct] = useState(normalizedProduct);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    const { name, value, type } = e.target;
    let finalValue: any = value;
    
    if (type === 'number') {
      const numValue = parseFloat(value);
      finalValue = isNaN(numValue) ? 0 : Math.round(numValue);
    } else if (type === 'checkbox') {
      finalValue = (e.target as HTMLInputElement).checked;
    }
    
    setProduct((prev: any) => ({ ...prev, [name]: finalValue }));
  };

  const handleAddBrand = async () => {
    if (!newBrandName.trim()) return;
    
    setLoading(true);
    try {
      const res = await fetch('/api/admin/brands', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: newBrandName.trim() })
      });
      
      if (res.ok) {
        const createdBrand = await res.json();
        toast.success(`Brand "${createdBrand.name}" created!`);
        setAvailableBrands((prev: any[]) => [...prev, createdBrand].sort((a, b) => a.name.localeCompare(b.name)));
        setProduct((prev: any) => ({ ...prev, brandName: createdBrand.name }));
        setNewBrandName("");
        setShowAddBrand(false);
      } else {
        const err = await res.json();
        toast.error(err.error || 'Failed to create brand');
      }
    } catch (error) {
      toast.error('Error creating brand');
    } finally {
      setLoading(false);
    }
  };

  const handlePriceInputChange = (countryCode: string, rawValue: string) => {
    const cleanValue = rawValue.replace(/[^\d,.]/g, '');
    const commaCount = (cleanValue.match(/,/g) || []).length;
    const dotCount = (cleanValue.match(/\./g) || []).length;
    
    let allowedValue = cleanValue;
    if (commaCount > 1) {
      const lastComma = cleanValue.lastIndexOf(',');
      allowedValue = cleanValue.substring(0, lastComma) + cleanValue.substring(lastComma + 1).replace(/,/g, '');
    }
    if (dotCount > 1) {
      const lastDot = cleanValue.lastIndexOf('.');
      allowedValue = cleanValue.substring(0, lastDot) + cleanValue.substring(lastDot + 1).replace(/\./g, '');
    }
    if (commaCount === 1 && dotCount === 1) {
      const lastComma = cleanValue.lastIndexOf(',');
      const lastDot = cleanValue.lastIndexOf('.');
      if (lastComma > lastDot) {
        allowedValue = cleanValue.replace(/\./g, '');
      } else {
        allowedValue = cleanValue.replace(/,/g, '');
      }
    }
    
    const countryCurrencyMap: Record<string, string> = {
      'AE': 'AED', 'SA': 'SAR', 'KW': 'KWD', 'BH': 'BHD', 'OM': 'OMR', 'QA': 'QAR'
    };

    let newPrices = [...(product.countryPrices || [])];
    const existingIndex = newPrices.findIndex((c: any) => c.country === countryCode);
    const parsedPrice = allowedValue === '' ? 0 : (parseCommaSeparatedPriceInput(allowedValue, countryCurrencyMap[countryCode] || 'AED') || 0);

    if (existingIndex > -1) {
      newPrices[existingIndex] = { 
        ...newPrices[existingIndex], 
        price: parsedPrice,
        _displayValue: rawValue // Store raw input value while editing to preserve dots/commas
      };
    } else {
      newPrices.push({
        country: countryCode,
        price: parsedPrice,
        currency: countryCurrencyMap[countryCode] || 'AED',
        active: true,
        _displayValue: rawValue
      });
    }
    
    setProduct({ ...product, countryPrices: newPrices });
  };

  const handlePriceInputBlur = (countryCode: string, currency: string) => {
    const cp = product.countryPrices?.find((c: any) => c.country === countryCode);
    if (cp && cp.price > 0) {
      const formatted = formatPriceForAdmin(cp.price, currency || 'AED');
      const newPrices = product.countryPrices.map((c: any) => 
        c.country === countryCode ? { ...c, _displayValue: formatted } : c
      );
      setProduct({ ...product, countryPrices: newPrices });
    }
  };

  const handleBasePriceChange = (rawValue: string) => {
    const cleanValue = rawValue.replace(/[^\d,.]/g, '');
    const commaCount = (cleanValue.match(/,/g) || []).length;
    const dotCount = (cleanValue.match(/\./g) || []).length;
    
    let allowedValue = cleanValue;
    if (commaCount > 1) {
      const lastComma = cleanValue.lastIndexOf(',');
      allowedValue = cleanValue.substring(0, lastComma) + cleanValue.substring(lastComma + 1).replace(/,/g, '');
    }
    if (dotCount > 1) {
      const lastDot = cleanValue.lastIndexOf('.');
      allowedValue = cleanValue.substring(0, lastDot) + cleanValue.substring(lastDot + 1).replace(/\./g, '');
    }
    if (commaCount === 1 && dotCount === 1) {
      const lastComma = cleanValue.lastIndexOf(',');
      const lastDot = cleanValue.lastIndexOf('.');
      if (lastComma > lastDot) {
        allowedValue = cleanValue.replace(/\./g, '');
      } else {
        allowedValue = cleanValue.replace(/,/g, '');
      }
    }
    
    if (allowedValue === '') {
      setProduct({ ...product, price: 0, _basePriceDisplay: '' });
      return;
    }
    const parsed = parseCommaSeparatedPriceInput(allowedValue, product.currency || 'USD');
    setProduct({ ...product, price: parsed || 0, _basePriceDisplay: rawValue });
  };

  const handleBasePriceBlur = () => {
    if (product.price > 0) {
      const formatted = formatPriceForAdmin(product.price, product.currency || 'USD');
      setProduct({ ...product, _basePriceDisplay: formatted });
    }
  };

  const handleDiscountChange = (rawValue: string) => {
    const cleanValue = rawValue.replace(/[^\d,.]/g, '');
    const commaCount = (cleanValue.match(/,/g) || []).length;
    const dotCount = (cleanValue.match(/\./g) || []).length;
    
    let allowedValue = cleanValue;
    if (commaCount > 1) {
      const lastComma = cleanValue.lastIndexOf(',');
      allowedValue = cleanValue.substring(0, lastComma) + cleanValue.substring(lastComma + 1).replace(/,/g, '');
    }
    if (dotCount > 1) {
      const lastDot = cleanValue.lastIndexOf('.');
      allowedValue = cleanValue.substring(0, lastDot) + cleanValue.substring(lastDot + 1).replace(/\./g, '');
    }
    if (commaCount === 1 && dotCount === 1) {
      const lastComma = cleanValue.lastIndexOf(',');
      const lastDot = cleanValue.lastIndexOf('.');
      if (lastComma > lastDot) {
        allowedValue = cleanValue.replace(/\./g, '');
      } else {
        allowedValue = cleanValue.replace(/,/g, '');
      }
    }
    
    if (allowedValue === '') {
      setProduct({ ...product, discountPrice: 0, _discountDisplay: '' });
      return;
    }
    const parsed = parseCommaSeparatedPriceInput(allowedValue, product.currency || 'USD');
    setProduct({ ...product, discountPrice: parsed || 0, _discountDisplay: rawValue });
  };

  const handleDiscountBlur = () => {
    if (product.discountPrice > 0) {
      const formatted = formatPriceForAdmin(product.discountPrice, product.currency || 'USD');
      setProduct({ ...product, _discountDisplay: formatted });
    }
  };

  const handleCategoryToggle = (categoryId: string) => {
    setProduct((prev: any) => {
      const currentIds = prev.categoryIds || [];
      if (currentIds.includes(categoryId)) {
        return {
          ...prev,
          categoryIds: currentIds.filter((id: string) => id !== categoryId)
        };
      } else {
        return {
          ...prev,
          categoryIds: [...currentIds, categoryId]
        };
      }
    });
  };

  const handleSkinToneToggle = (skinToneId: string) => {
    setProduct((prev: any) => {
      const currentIds = prev.skinToneIds || [];
      if (currentIds.includes(skinToneId)) {
        return {
          ...prev,
          skinToneIds: currentIds.filter((id: string) => id !== skinToneId)
        };
      } else {
        return {
          ...prev,
          skinToneIds: [...currentIds, skinToneId]
        };
      }
    });
  };

  const handleSkinConcernToggle = (concernId: string) => {
    setProduct((prev: any) => {
      const currentIds = prev.skinConcernIds || [];
      if (currentIds.includes(concernId)) {
        return {
          ...prev,
          skinConcernIds: currentIds.filter((id: string) => id !== concernId)
        };
      } else {
        return {
          ...prev,
          skinConcernIds: [...currentIds, concernId]
        };
      }
    });
  };

  const handleSubCategoryToggle = (subCatId: string) => {
    setProduct((prev: any) => {
      const currentIds = prev.subCategoryIds || [];
      if (currentIds.includes(subCatId)) {
        return {
          ...prev,
          subCategoryIds: currentIds.filter((id: string) => id !== subCatId)
        };
      } else {
        return {
          ...prev,
          subCategoryIds: [...currentIds, subCatId]
        };
      }
    });
  };

  const handleSave = async () => {
    if (!product.name || !product.name.trim()) {
      toast.error('Product title/name is required');
      return;
    }

    const validCountryPrices = (product.countryPrices || []).filter((cp: any) => Number(cp.price) > 0);
    if (validCountryPrices.length === 0) {
      toast.error('At least one country price must be set. Product will not be visible without prices.');
      return;
    }
    
    setLoading(true);
    try {
      // Ensure all numeric values are proper numbers before sending
      const safeCountryPrices = (product.countryPrices || []).map((cp: any) => ({
        ...cp,
        price: typeof cp.price === 'number' ? cp.price : Number(cp.price) || 0,
      }));
      
      const payload = {
        name: product.name,
        slug: product.slug || undefined,
        sku: product.sku || null,
        description: product.description,
        benefits: product.benefits,
        ingredients: product.ingredients,
        howToUse: product.howToUse,
        price: typeof product.price === 'number' ? product.price : Number(product.price) || 0,
        discountPrice: typeof product.discountPrice === 'number' ? product.discountPrice : Number(product.discountPrice) || 0,
        stockQuantity: (Number(product.dubaiStock) || 0) + (Number(product.kuwaitStock) || 0),
        dubaiStock: Number(product.dubaiStock) || 0,
        kuwaitStock: Number(product.kuwaitStock) || 0,
        active: product.active,
        hot: product.hot,
        trending: product.trending,
        clearanceSale: product.clearanceSale,
        promotion: product.promotion,
        mainImage: product.mainImage || '',
        images: product.images || [],
        brandName: product.brandName,
        categoryIds: product.categoryIds,
        skinToneIds: product.skinToneIds,
        skinConcernIds: product.skinConcernIds,
        subCategoryIds: product.subCategoryIds,
        subCategoryId: product.subCategoryId || product.subCategoryIds?.[0] || null,
        tags: product.tags || [],
        countryPrices: safeCountryPrices,
        weight: product.weight,
        weightUnit: product.weightUnit,
        deliveryFeeOption: product.deliveryCharge ? 'DEFAULT' : 'FREE',
        vatOption: product.vatCharge ? 'DEFAULT' : 'EXEMPT',
      };
      console.log("Edit form payload:", JSON.stringify(payload, null, 2));
      
      const res = await fetch(`/api/admin/products/${product.id}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (res.ok) {
        // Offer-section membership lives on OfferSection documents, not on
        // Product, so it's saved via its own endpoint rather than the main
        // product payload above.
        if (offerSections.length > 0) {
          await fetch(`/api/admin/products/${product.id}/offer-sections`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ offerSectionIds: product.offerSectionIds }),
          }).catch(() => {
            toast.error('Product saved, but offer section assignment failed');
          });
        }
        toast.success('Product updated successfully!');
        router.refresh();
      } else {
        const errorData = await res.json();
        toast.error(errorData.error || 'Failed to update product');
      }
    } catch (error) {
      toast.error('Error saving product');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-8 pb-20">
      <div className="flex items-center justify-between">
        <Link href="/ueadmin/products" className="inline-flex items-center gap-2 text-[10px] font-black uppercase tracking-widest text-black/30 hover:text-black transition">
          <ArrowLeft size={14} /> Back to Inventory
        </Link>
        <button
          onClick={handleSave}
          disabled={loading}
          className="bg-black text-white px-8 py-4 rounded-full text-xs font-black uppercase tracking-widest flex items-center gap-2 hover:scale-105 active:scale-95 transition-all shadow-xl shadow-black/10 disabled:opacity-50"
        >
          {loading ? <Loader2 className="animate-spin" size={16} /> : <Save size={16} />}
          {loading ? 'Saving...' : 'Save Changes'}
        </button>
      </div>

      <div>
        <h1 className="text-4xl font-black tracking-tight text-black flex items-center gap-3">
           Edit Product
        </h1>
        <p className="text-sm font-medium text-black/30 mt-1 uppercase tracking-[0.2em]">#{product.id}</p>
      </div>

      <div className="grid lg:grid-cols-3 gap-8">
        <div className="lg:col-span-2 space-y-8">
          {/* General Info */}
          <section className="glass-panel-heavy p-8 rounded-[2.5rem] border border-black/5 bg-white shadow-sm space-y-6">
            <h3 className="text-sm font-black uppercase tracking-widest text-black/20 flex items-center gap-2">
              <Package size={14} /> General Info
            </h3>
            
            <div className="space-y-6">
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black uppercase tracking-widest text-black/40 px-2">Product Name</label>
                    <input 
                      name="name"
                      value={product.name || ''}
                      onChange={handleChange}
                      className="w-full bg-black/5 border-none rounded-2xl px-5 py-4 text-sm font-bold focus:ring-2 focus:ring-black outline-none transition-all"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black uppercase tracking-widest text-black/40 px-2">URL Slug</label>
                    <input 
                      name="slug"
                      value={product.slug || ''}
                      onChange={handleChange}
                      className="w-full bg-black/5 border-none rounded-2xl px-5 py-4 text-sm font-bold focus:ring-2 focus:ring-black outline-none transition-all font-mono"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black uppercase tracking-widest text-black/40 px-2">Brand</label>
                  <div className="flex gap-2">
                    <div className="relative flex-1">
                      <select
                        name="brandName"
                        value={product.brandName}
                        onChange={handleChange}
                        className="w-full bg-black/5 border-none rounded-2xl px-5 py-4 text-sm font-bold focus:ring-2 focus:ring-black outline-none appearance-none cursor-pointer"
                      >
                        <option value="">Select Brand</option>
                        {availableBrands.map(b => (
                          <option key={b.name} value={b.name}>{b.name}</option>
                        ))}
                      </select>
                      <Tag className="absolute right-5 top-1/2 -translate-y-1/2 pointer-events-none text-black/20" size={16} />
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowAddBrand(!showAddBrand)}
                      className="p-4 bg-black/5 rounded-2xl hover:bg-black hover:text-white transition-all text-black/40"
                      title="Add New Brand"
                    >
                      <Plus size={20} />
                    </button>
                  </div>

                  {showAddBrand && (
                    <motion.div 
                      initial={{ opacity: 0, y: -10 }} 
                      animate={{ opacity: 1, y: 0 }}
                      className="mt-3 p-4 bg-black/5 rounded-2xl border border-dashed border-black/10 flex gap-2 items-center"
                    >
                      <input
                        type="text"
                        placeholder="New brand name..."
                        value={newBrandName}
                        onChange={(e) => setNewBrandName(e.target.value)}
                        className="flex-1 bg-white border-none rounded-xl px-4 py-2 text-sm font-bold focus:ring-2 focus:ring-black outline-none"
                      />
                      <button
                        type="button"
                        onClick={handleAddBrand}
                        className="px-4 py-2 bg-black text-white text-[10px] font-black uppercase tracking-widest rounded-xl hover:scale-105 active:scale-95 transition-all"
                      >
                        Add
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowAddBrand(false)}
                        className="p-2 text-black/30 hover:text-red-500 transition-colors"
                      >
                        <X size={16} />
                      </button>
                    </motion.div>
                  )}
                </div>
              </div>

            {/* 4 Description Tabs (Page 10 Feedback) */}
            <div className="space-y-4 pt-2">
              <div className="flex items-center justify-between">
                <label className="text-[10px] font-black uppercase tracking-widest text-black/40 px-2">
                  Product Details & Description Tabs
                </label>
                <span className="text-[10px] text-black/30 font-bold uppercase tracking-wider">4 Sections Available</span>
              </div>

              {/* Tab Navigation */}
              <div className="flex p-1 bg-black/5 rounded-2xl gap-1 overflow-x-auto">
                {[
                  { id: 'short', label: 'Short Description', filled: !!product.description },
                  { id: 'benefits', label: 'Benefits', filled: !!product.benefits },
                  { id: 'ingredients', label: 'Ingredients', filled: !!product.ingredients },
                  { id: 'howToUse', label: 'How to Use', filled: !!product.howToUse },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveDescTab(tab.id as any)}
                    className={`flex-1 py-3 px-4 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-2 whitespace-nowrap ${
                      activeDescTab === tab.id
                        ? 'bg-black text-white shadow-md'
                        : 'text-black/60 hover:text-black hover:bg-black/5'
                    }`}
                  >
                    <span>{tab.label}</span>
                    {tab.filled && (
                      <span className={`w-1.5 h-1.5 rounded-full ${activeDescTab === tab.id ? 'bg-emerald-400' : 'bg-emerald-600'}`} />
                    )}
                  </button>
                ))}
              </div>

              {/* Tab Content */}
              {activeDescTab === 'short' && (
                <div className="space-y-1.5 animate-fadeIn">
                  <RichTextEditor
                    name="description"
                    value={product.description || ''}
                    onChange={(value) => setProduct({ ...product, description: value, shortDescription: value })}
                    placeholder="Short product overview and description... (Use toolbar for formatting)"
                    label="Short Description / Overview"
                    rows={6}
                  />
                </div>
              )}

              {activeDescTab === 'benefits' && (
                <div className="space-y-1.5 animate-fadeIn">
                  <RichTextEditor
                    name="benefits"
                    value={product.benefits || ''}
                    onChange={(value) => setProduct({ ...product, benefits: value })}
                    placeholder="Key benefits and proven results of the product..."
                    label="Product Benefits"
                    rows={6}
                  />
                </div>
              )}

              {activeDescTab === 'ingredients' && (
                <div className="space-y-1.5 animate-fadeIn">
                  <RichTextEditor
                    name="ingredients"
                    value={product.ingredients || ''}
                    onChange={(value) => setProduct({ ...product, ingredients: value })}
                    placeholder="Key ingredients (e.g., Niacinamide, Centella Asiatica, Hyaluronic Acid)..."
                    label="Ingredients & Formulation"
                    rows={6}
                  />
                </div>
              )}

              {activeDescTab === 'howToUse' && (
                <div className="space-y-1.5 animate-fadeIn">
                  <RichTextEditor
                    name="howToUse"
                    value={product.howToUse || ''}
                    onChange={(value) => setProduct({ ...product, howToUse: value })}
                    placeholder="Step-by-step application instructions..."
                    label="How to Use"
                    rows={6}
                  />
                </div>
              )}
            </div>

            {/* Taxonomy Dropdowns (Page 10 Feedback: Category, Sub Category, Skin Type, Skin Concern) */}
            <div className="pt-4 border-t border-black/5 space-y-6">
              <h4 className="text-xs font-black uppercase tracking-widest text-black/30">Taxonomy & Categorization</h4>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {/* Category Dropdown */}
                <div className="space-y-1.5">
                  <label className="text-[10px] font-black uppercase tracking-widest text-black/40 px-2">Category *</label>
                  <div className="relative">
                    <select
                      value={product.categoryIds?.[0] || ''}
                      onChange={(e) => {
                        const selectedId = e.target.value;
                        setProduct((prev: any) => ({
                          ...prev,
                          categoryIds: selectedId ? [selectedId] : []
                        }));
                      }}
                      className="w-full bg-black/5 border-none rounded-2xl px-5 py-4 text-sm font-bold focus:ring-2 focus:ring-black outline-none appearance-none cursor-pointer"
                    >
                      <option value="">Select Category</option>
                      {categories.map((cat) => (
                        <option key={cat.id} value={cat.id}>{cat.name}</option>
                      ))}
                    </select>
                    <ChevronDown className="absolute right-5 top-1/2 -translate-y-1/2 pointer-events-none text-black/30" size={16} />
                  </div>
                </div>

                {/* Sub-Category Dropdown */}
                <div className="space-y-1.5">
                  <label className="text-[10px] font-black uppercase tracking-widest text-black/40 px-2">Sub-Category *</label>
                  <div className="relative">
                    <select
                      value={product.subCategoryId || product.subCategoryIds?.[0] || ''}
                      onChange={(e) => {
                        const selectedId = e.target.value;
                        setProduct((prev: any) => ({
                          ...prev,
                          subCategoryId: selectedId,
                          subCategoryIds: selectedId ? [selectedId] : []
                        }));
                      }}
                      className="w-full bg-black/5 border-none rounded-2xl px-5 py-4 text-sm font-bold focus:ring-2 focus:ring-black outline-none appearance-none cursor-pointer"
                    >
                      <option value="">Select Sub-Category</option>
                      {subCategories.map((subCat) => (
                        <option key={subCat.id} value={subCat.id}>
                          {subCat.name} {subCat.category?.name ? `(${subCat.category.name})` : ''}
                        </option>
                      ))}
                    </select>
                    <ChevronDown className="absolute right-5 top-1/2 -translate-y-1/2 pointer-events-none text-black/30" size={16} />
                  </div>
                </div>

                {/* Skin Type Dropdown */}
                <div className="space-y-1.5">
                  <label className="text-[10px] font-black uppercase tracking-widest text-black/40 px-2">Skin Type *</label>
                  <div className="relative">
                    <select
                      value={product.skinToneIds?.[0] || ''}
                      onChange={(e) => {
                        const selectedId = e.target.value;
                        setProduct((prev: any) => ({
                          ...prev,
                          skinToneIds: selectedId ? [selectedId] : []
                        }));
                      }}
                      className="w-full bg-black/5 border-none rounded-2xl px-5 py-4 text-sm font-bold focus:ring-2 focus:ring-black outline-none appearance-none cursor-pointer"
                    >
                      <option value="">Select Skin Type</option>
                      {skinTones.map((tone) => (
                        <option key={tone.id} value={tone.id}>{tone.name}</option>
                      ))}
                    </select>
                    <ChevronDown className="absolute right-5 top-1/2 -translate-y-1/2 pointer-events-none text-black/30" size={16} />
                  </div>
                </div>

                {/* Skin Concern Dropdown */}
                <div className="space-y-1.5">
                  <label className="text-[10px] font-black uppercase tracking-widest text-black/40 px-2">Skin Concern *</label>
                  <div className="relative">
                    <select
                      value={product.skinConcernIds?.[0] || ''}
                      onChange={(e) => {
                        const selectedId = e.target.value;
                        setProduct((prev: any) => ({
                          ...prev,
                          skinConcernIds: selectedId ? [selectedId] : []
                        }));
                      }}
                      className="w-full bg-black/5 border-none rounded-2xl px-5 py-4 text-sm font-bold focus:ring-2 focus:ring-black outline-none appearance-none cursor-pointer"
                    >
                      <option value="">Select Skin Concern</option>
                      {skinConcerns.map((concern) => (
                        <option key={concern.id} value={concern.id}>{concern.name}</option>
                      ))}
                    </select>
                    <ChevronDown className="absolute right-5 top-1/2 -translate-y-1/2 pointer-events-none text-black/30" size={16} />
                  </div>
                </div>
              </div>
            </div>
            </div>
          </section>

          {/* Country-Specific Pricing */}
          <section className="glass-panel-heavy p-8 rounded-[2.5rem] border border-black/5 bg-white shadow-sm space-y-6">
            <h3 className="text-sm font-black uppercase tracking-widest text-black/20 flex items-center gap-2">
              <Globe size={14} /> Country-Specific Pricing
            </h3>
            
            <div className="space-y-4">
              <div className="mb-4 p-4 bg-blue-50 rounded-2xl border border-blue-100">
                <p className="text-xs text-blue-700">
                  <strong>Enter prices as simple numbers:</strong> Just type the price (e.g., 56 for 56 AED, 10 for 10 KWD).
                  That's it - no decimals needed!
                </p>
              </div>

              <div className="space-y-3">
                {['AE', 'SA', 'KW', 'BH', 'OM', 'QA'].map((countryCode) => {
                  const cp = product.countryPrices?.find((c: any) => c.country === countryCode);
                  const displayValue = cp?._displayValue || (cp?.price ? formatPriceForAdmin(cp.price, cp.currency || 'AED') : '');
                  return (
                    <div key={countryCode} className="grid grid-cols-12 gap-3 items-center p-4 bg-black/5 rounded-2xl border border-black/10">
                      <div className="col-span-4 space-y-1">
                        <label className="text-[10px] font-black uppercase tracking-widest text-black/40">Country & Currency</label>
                        <div className="text-sm font-bold flex items-center gap-2">
                          {countryCode}
                          <span className="text-xs text-black/40">({cp?.currency || 'AED'})</span>
                        </div>
                      </div>
                      <div className="col-span-5 space-y-1">
                        <label className="text-[10px] font-black uppercase tracking-widest text-black/40">Price</label>
                        <input
                          type="text"
                          placeholder="0"
                          value={displayValue}
                          onChange={(e) => handlePriceInputChange(countryCode, e.target.value)}
                          onBlur={() => handlePriceInputBlur(countryCode, cp?.currency || 'AED')}
                          className="w-full bg-white border-none rounded-xl px-3 py-2 text-sm font-bold focus:ring-2 focus:ring-black outline-none"
                        />
                      </div>
                      <div className="col-span-3 flex justify-end">
                        <div className={`w-3 h-3 rounded-full ${cp?.price && Number(cp.price) > 0 ? 'bg-green-500' : 'bg-gray-300'}`}
                             title={cp?.price && Number(cp.price) > 0 ? 'Price set' : 'No price set'}>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
              <OfferPricePreview
                productId={product.id}
                brandName={product.brandName}
                categoryIds={product.categoryIds}
                countryPrices={product.countryPrices || []}
              />
            </div>
          </section>

          {/* Stock & SKU */}
          <section className="glass-panel-heavy p-8 rounded-[2.5rem] border border-black/5 bg-white shadow-sm space-y-6">
            <h3 className="text-sm font-black uppercase tracking-widest text-black/20 flex items-center gap-2">
              <Box size={14} /> Stock & SKU
            </h3>
            
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="space-y-1.5">
                <label className="text-[10px] font-black uppercase tracking-widest text-black/40 px-2">Stock Quantity</label>
                <div className="relative">
                  <input
                    name="stockQuantity"
                    type="number"
                    value={product.stockQuantity || 0}
                    onChange={handleChange}
                    className="w-full bg-black/5 border-none rounded-2xl px-5 py-4 text-sm font-bold"
                  />
                  <Package className="absolute right-5 top-1/2 -translate-y-1/2 text-black/20" size={16} />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-[10px] font-black uppercase tracking-widest text-black/40 px-2">SKU</label>
                <div className="relative">
                  <input
                    name="sku"
                    value={product.sku || ''}
                    onChange={handleChange}
                    placeholder="e.g. LDS-001-BLK"
                    className="w-full bg-black/5 border-none rounded-2xl px-5 py-4 text-sm font-bold"
                  />
                  <Hash className="absolute right-5 top-1/2 -translate-y-1/2 text-black/20" size={16} />
                </div>
              </div>
            </div>
          </section>

          {/* Weight Information */}
          <section className="glass-panel-heavy p-8 rounded-[2.5rem] border border-black/5 bg-white shadow-sm space-y-6">
            <h3 className="text-sm font-black uppercase tracking-widest text-black/20 flex items-center gap-2">
              <Scale size={14} /> Shipping & Weight
            </h3>
            
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="space-y-1.5">
                <label className="text-[10px] font-black uppercase tracking-widest text-black/40 px-2">Weight</label>
                <div className="relative">
                  <input
                    type="number"
                    name="weight"
                    step="0.01"
                    value={product.weight}
                    onChange={handleChange}
                    min="0"
                    placeholder="0.00"
                    className="w-full bg-black/5 border-none rounded-2xl px-5 py-4 text-sm font-bold focus:ring-2 focus:ring-black outline-none transition-all"
                  />
                  <Scale className="absolute right-5 top-1/2 -translate-y-1/2 pointer-events-none text-black/20" size={16} />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-[10px] font-black uppercase tracking-widest text-black/40 px-2">Unit</label>
                <div className="flex gap-4 p-4 bg-black/5 rounded-2xl h-[52px] items-center">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="radio"
                      name="weightUnit"
                      value="g"
                      checked={product.weightUnit === 'g'}
                      onChange={handleChange}
                      className="w-4 h-4 text-black border-black/10 text-black focus:ring-black"
                    />
                    <span className="text-sm font-bold">Gram (g)</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="radio"
                      name="weightUnit"
                      value="kg"
                      checked={product.weightUnit === 'kg'}
                      onChange={handleChange}
                      className="w-4 h-4 text-black border-black/10 text-black focus:ring-black"
                    />
                    <span className="text-sm font-bold">Kilogram (kg)</span>
                  </label>
                </div>
              </div>
            </div>
          </section>

          {/* VAT & Delivery Section */}
          <section className="glass-panel-heavy p-8 rounded-[2.5rem] border border-black/5 bg-white shadow-sm space-y-6">
            <div className="flex items-center gap-3">
              <div className="p-2.5 bg-black/5 rounded-2xl text-black">
                <Truck size={18} />
              </div>
              <div>
                <h3 className="text-sm font-black uppercase tracking-widest text-black/80">
                  VAT &amp; Delivery Settings
                </h3>
                <p className="text-xs text-black/40 font-medium">
                  Toggle delivery charge and VAT on or off for this product (Default is ON)
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-2">
              {/* Delivery Charge Toggle */}
              <div className="p-6 rounded-2xl bg-black/[0.02] border border-black/5 flex items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-black uppercase tracking-wider text-black">
                      Delivery Charge
                    </span>
                    <span className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full ${
                      product.deliveryCharge 
                        ? 'bg-black text-white' 
                        : 'bg-emerald-100 text-emerald-800'
                    }`}>
                      {product.deliveryCharge ? 'ON' : 'OFF'}
                    </span>
                  </div>
                  <p className="text-[11px] text-black/50 leading-relaxed">
                    {product.deliveryCharge 
                      ? 'Standard delivery charge applies when ordering this product.' 
                      : 'This product will NOT get delivery charge (Free Delivery).'}
                  </p>
                </div>

                <button
                  type="button"
                  role="switch"
                  aria-checked={product.deliveryCharge}
                  onClick={() => setProduct((prev: any) => ({ ...prev, deliveryCharge: !prev.deliveryCharge }))}
                  className={`relative inline-flex h-8 w-14 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                    product.deliveryCharge ? 'bg-black' : 'bg-gray-200'
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className={`pointer-events-none inline-block h-7 w-7 transform rounded-full bg-white shadow-md ring-0 transition duration-200 ease-in-out ${
                      product.deliveryCharge ? 'translate-x-6' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              {/* VAT Toggle */}
              <div className="p-6 rounded-2xl bg-black/[0.02] border border-black/5 flex items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-black uppercase tracking-wider text-black">
                      VAT
                    </span>
                    <span className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full ${
                      product.vatCharge 
                        ? 'bg-black text-white' 
                        : 'bg-emerald-100 text-emerald-800'
                    }`}>
                      {product.vatCharge ? 'ON' : 'OFF'}
                    </span>
                  </div>
                  <p className="text-[11px] text-black/50 leading-relaxed">
                    {product.vatCharge 
                      ? 'Standard VAT applies when ordering this product.' 
                      : 'This product will NOT get VAT charge (Tax Exempt).'}
                  </p>
                </div>

                <button
                  type="button"
                  role="switch"
                  aria-checked={product.vatCharge}
                  onClick={() => setProduct((prev: any) => ({ ...prev, vatCharge: !prev.vatCharge }))}
                  className={`relative inline-flex h-8 w-14 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                    product.vatCharge ? 'bg-black' : 'bg-gray-200'
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className={`pointer-events-none inline-block h-7 w-7 transform rounded-full bg-white shadow-md ring-0 transition duration-200 ease-in-out ${
                      product.vatCharge ? 'translate-x-6' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>
            </div>
          </section>

          {/* SEO Tags */}
          <section className="glass-panel-heavy p-8 rounded-[2.5rem] border border-black/5 bg-white shadow-sm space-y-6">
            <h3 className="text-sm font-black uppercase tracking-widest text-black/20 flex items-center gap-2">
              <Search size={14} /> SEO Tags
            </h3>
            
            <div className="space-y-4">
              <div className="space-y-1.5">
                <label className="text-[10px] font-black uppercase tracking-widest text-black/40 px-2">Tags (Press Enter to add)</label>
                <div className="relative">
                  <input
                    placeholder="Type a tag and press Enter"
                    className="w-full bg-black/5 border-none rounded-2xl px-5 py-4 text-sm font-bold"
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        const input = e.target as HTMLInputElement;
                        const tag = input.value.trim();
                        if (tag && !(product.tags || []).includes(tag)) {
                          setProduct({ ...product, tags: [...(product.tags || []), tag] });
                          input.value = '';
                        }
                      }
                    }}
                  />
                  <Tag className="absolute right-5 top-1/2 -translate-y-1/2 text-black/20" size={16} />
                </div>
              </div>

              {(product.tags || []).length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {product.tags.map((tag: string, idx: number) => (
                    <span 
                      key={idx} 
                      className="flex items-center gap-2 px-4 py-2 bg-black text-white rounded-full text-xs font-bold"
                    >
                      {tag}
                      <button 
                        type="button"
                        onClick={() => setProduct({ ...product, tags: product.tags.filter((_: any, i: number) => i !== idx) })}
                      >
                        <X size={12} />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>
          </section>
        </div>

        <div className="space-y-8">
          <section className="glass-panel-heavy p-8 rounded-[2.5rem] border border-black/5 bg-white shadow-sm space-y-6">
            <div className="flex items-center gap-3 mb-2">
              <div className="p-2 bg-black/5 rounded-xl"><Tag size={16} /></div>
              <h3 className="font-bold">Status & Vibes</h3>
            </div>
            <div className="space-y-3">
              <label className="flex items-center gap-3 px-4 py-2 bg-black/5 rounded-xl cursor-pointer">
                <input 
                  type="checkbox"
                  name="active"
                  checked={product.active}
                  onChange={(e) => setProduct({...product, active: e.target.checked})}
                  className="w-4 h-4 rounded border-black/10 text-black focus:ring-black"
                />
                <span className="text-xs font-bold uppercase tracking-wider">Active / Visible</span>
              </label>
              
              <label className="flex items-center gap-3 px-4 py-2 bg-black/5 rounded-xl cursor-pointer">
                <input 
                  type="checkbox"
                  name="hot"
                  checked={product.hot}
                  onChange={(e) => setProduct({...product, hot: e.target.checked})}
                  className="w-4 h-4 rounded border-black/10 text-black focus:ring-black"
                />
                <span className="text-xs font-bold uppercase tracking-wider">Hot Item</span>
              </label>

              <label className="flex items-center gap-3 px-4 py-2 bg-black/5 rounded-xl cursor-pointer">
                <input 
                  type="checkbox"
                  name="trending"
                  checked={product.trending}
                  onChange={(e) => setProduct({...product, trending: e.target.checked})}
                  className="w-4 h-4 rounded border-black/10 text-black focus:ring-black"
                />
                <span className="text-xs font-bold uppercase tracking-wider">Trending</span>
              </label>

              <label className="flex items-center gap-3 px-4 py-2 bg-black/5 rounded-xl cursor-pointer">
                <input 
                  type="checkbox"
                  name="clearanceSale"
                  checked={product.clearanceSale}
                  onChange={(e) => setProduct({...product, clearanceSale: e.target.checked})}
                  className="w-4 h-4 rounded border-black/10 text-black focus:ring-black"
                />
                <span className="text-xs font-bold uppercase tracking-wider">Clearance Sale</span>
              </label>

              <label className="flex items-center gap-3 px-4 py-2 bg-black/5 rounded-xl cursor-pointer">
                <input 
                  type="checkbox"
                  name="promotion"
                  checked={product.promotion}
                  onChange={(e) => setProduct({...product, promotion: e.target.checked})}
                  className="w-4 h-4 rounded border-black/10 text-black focus:ring-black"
                />
                <span className="text-xs font-bold uppercase tracking-wider">Promotion</span>
              </label>
            </div>
          </section>

          {offerSections.length > 0 && (
            <section className="glass-panel-heavy p-8 rounded-[2.5rem] border border-black/5 bg-white shadow-sm space-y-6">
              <div className="flex items-center gap-3 mb-2">
                <div className="p-2 bg-black/5 rounded-xl"><Sparkles size={16} /></div>
                <h3 className="font-bold">Offer Sections</h3>
              </div>
              <p className="text-[10px] text-black/40 -mt-4">
                Show this product in these admin-curated sections on the Offers page and homepage.
              </p>
              <div className="space-y-3">
                {offerSections.map((section) => (
                  <label key={section.id} className="flex items-center gap-3 px-4 py-2 bg-black/5 rounded-xl cursor-pointer">
                    <input
                      type="checkbox"
                      checked={product.offerSectionIds.includes(section.id)}
                      onChange={(e) =>
                        setProduct((prev: any) => ({
                          ...prev,
                          offerSectionIds: e.target.checked
                            ? [...prev.offerSectionIds, section.id]
                            : prev.offerSectionIds.filter((sid: string) => sid !== section.id),
                        }))
                      }
                      className="w-4 h-4 rounded border-black/10 text-black focus:ring-black"
                    />
                    <span className="text-xs font-bold uppercase tracking-wider">{section.title}</span>
                  </label>
                ))}
              </div>
            </section>
          )}

          <section className="glass-panel-heavy p-8 rounded-[2.5rem] border border-black/5 bg-white shadow-sm space-y-6">
            <div className="flex items-center gap-3 mb-2">
              <div className="p-2 bg-black/5 rounded-xl"><Package size={16} /></div>
              <h3 className="font-bold">Dual Warehouse Inventory</h3>
            </div>
            <div className="space-y-4">
               <div className="flex items-center justify-between">
                  <span className="text-[10px] font-black uppercase tracking-widest text-black/40 flex items-center gap-1.5">
                    <span>🇦🇪</span> Dubai Stock
                  </span>
                  <input 
                    name="dubaiStock"
                    type="number"
                    min="0"
                    value={product.dubaiStock ?? 0}
                    onChange={(e) => {
                      const val = Number(e.target.value) || 0;
                      setProduct((prev: any) => ({
                        ...prev,
                        dubaiStock: val,
                        stockQuantity: val + (Number(prev.kuwaitStock) || 0)
                      }));
                    }}
                    className="w-24 bg-black/5 border-none rounded-lg p-2 text-center font-black"
                  />
               </div>

               <div className="flex items-center justify-between">
                  <span className="text-[10px] font-black uppercase tracking-widest text-black/40 flex items-center gap-1.5">
                    <span>🇰🇼</span> Kuwait Stock
                  </span>
                  <input 
                    name="kuwaitStock"
                    type="number"
                    min="0"
                    value={product.kuwaitStock ?? 0}
                    onChange={(e) => {
                      const val = Number(e.target.value) || 0;
                      setProduct((prev: any) => ({
                        ...prev,
                        kuwaitStock: val,
                        stockQuantity: val + (Number(prev.dubaiStock) || 0)
                      }));
                    }}
                    className="w-24 bg-black/5 border-none rounded-lg p-2 text-center font-black"
                  />
               </div>

               <div className="flex items-center justify-between pt-2 border-t border-black/5">
                  <span className="text-[10px] font-black uppercase tracking-widest text-black/20">Total Stock</span>
                  <span className="font-mono font-black text-sm bg-emerald-50 text-emerald-700 px-3 py-1 rounded-lg">
                    {(Number(product.dubaiStock) || 0) + (Number(product.kuwaitStock) || 0)} Units
                  </span>
               </div>

               <div className="flex items-center justify-between pt-2 border-t border-black/5">
                  <span className="text-[10px] font-black uppercase tracking-widest text-black/20">Base Price (USD)</span>
                  <input 
                    name="price"
                    type="text"
                    value={product._basePriceDisplay || (product.price ? formatPriceForAdmin(product.price, "USD") : "")}
                    onChange={(e) => handleBasePriceChange(e.target.value)}
                    onBlur={handleBasePriceBlur}
                    placeholder="0.00"
                    className="w-24 bg-black/5 border-none rounded-lg p-2 text-center font-black"
                  />
               </div>
               <div className="flex items-center justify-between pt-2 border-t border-black/5">
                  <span className="text-[10px] font-black uppercase tracking-widest text-black/20">Discount Price (USD)</span>
                  <input 
                    name="discountPrice"
                    type="text"
                    value={product._discountDisplay || (product.discountPrice ? formatPriceForAdmin(product.discountPrice, "USD") : "")}
                    onChange={(e) => handleDiscountChange(e.target.value)}
                    onBlur={handleDiscountBlur}
                    placeholder="0.00"
                    className="w-24 bg-black/5 border-none rounded-lg p-2 text-center font-black text-red-500"
                  />
               </div>
            </div>
          </section>

          <section className="glass-panel-heavy p-8 rounded-[2.5rem] border border-black/5 bg-white shadow-sm space-y-6">
            <div className="flex items-center gap-3 mb-2">
              <div className="p-2 bg-black/5 rounded-xl"><ImageIcon size={16} /></div>
              <h3 className="font-bold">Media Assets</h3>
            </div>

            {/* Image Ratio Recommendation & Perfect Display Control */}
            <div className="p-4 sm:p-5 bg-gradient-to-r from-pink-50/90 via-purple-50/80 to-emerald-50/90 rounded-2xl border border-pink-200/80 shadow-2xs flex items-start gap-3.5">
              <div className="p-2 bg-white rounded-xl text-[#890754] shadow-xs shrink-0 mt-0.5 border border-pink-100">
                <Sparkles size={18} />
              </div>
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <h4 className="text-xs font-black uppercase tracking-wider text-[#890754]">
                    Recommended Product Image Ratio for Perfect Framing
                  </h4>
                  <span className="text-[10px] font-black uppercase bg-[#890754] text-white px-2 py-0.5 rounded-full">
                    1:1 Square (1000 × 1000 px)
                  </span>
                </div>
                <p className="text-xs text-gray-700 font-medium leading-relaxed">
                  For crystal-clear product display in the geometric pinwheel, routine coverflow, and product cards, upload high-resolution <strong>1:1 Square (1000 × 1000 px)</strong> images with a transparent PNG background or clean white studio backdrop.
                </p>
              </div>
            </div>
            
            <div className="space-y-6">
              <div className="space-y-2">
                <label className="text-[10px] font-black uppercase tracking-widest text-black/20 ml-2">Main Image</label>
                <div className="relative group aspect-square rounded-2xl bg-black/5 overflow-hidden border border-black/5">
                  {product.mainImage ? (
                    <>
                      <img src={product.mainImage} alt="Product" className="w-full h-full object-cover" />
                      <button 
                        onClick={() => setProduct({...product, mainImage: ''})}
                        className="absolute top-2 right-2 p-1.5 bg-black/50 text-white rounded-full hover:bg-black transition-all opacity-0 group-hover:opacity-100"
                      >
                        <X size={14} />
                      </button>
                    </>
                  ) : (
                    <label className="w-full h-full flex flex-col items-center justify-center cursor-pointer hover:bg-black/10 transition-all">
                      <ImageIcon size={24} className="text-black/20 mb-2" />
                      <span className="text-[10px] font-black uppercase tracking-widest text-black/40">Upload Main</span>
                      <input 
                        type="file" 
                        className="hidden" 
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          if (!file) return;
                          const tid = toast.loading('Uploading...');
                          try {
                            const fd = new FormData();
                            fd.append('file', file);
                            fd.append('folder', 'ecommerce/products');
                            const res = await fetch('/api/admin/upload', { method: 'POST', body: fd });
                            const data = await res.json();
                            if (data.url) {
                              setProduct({...product, mainImage: data.url});
                              toast.success('Uploaded!', { id: tid });
                            }
                          } catch (err) { toast.error('Upload failed', { id: tid }); }
                        }}
                      />
                    </label>
                  )}
                </div>
              </div>

              <div className="space-y-2">
                <label className="text-[10px] font-black uppercase tracking-widest text-black/20 ml-2">Gallery</label>
                <div className="grid grid-cols-2 gap-3">
                  {product.images?.map((img: string, idx: number) => (
                    <div key={idx} className="aspect-square rounded-xl bg-black/5 overflow-hidden border border-black/5 relative group">
                      <img src={img} alt="Gallery" className="w-full h-full object-cover" />
                      <button 
                        onClick={() => {
                          const newImgs = [...(product.images || [])];
                          newImgs.splice(idx, 1);
                          setProduct({...product, images: newImgs});
                        }}
                        className="absolute top-1.5 right-1.5 p-1 bg-black/50 text-white rounded-full hover:bg-black transition-all opacity-0 group-hover:opacity-100"
                      >
                        <X size={12} />
                      </button>
                    </div>
                  ))}
                  <label className="aspect-square rounded-xl bg-black/5 border-2 border-dashed border-black/10 hover:border-black/20 transition-all flex flex-col items-center justify-center cursor-pointer group">
                    <ImageIcon className="text-black/20 mb-1" size={16} />
                    <span className="text-[8px] font-black uppercase tracking-widest text-black/40">Add</span>
                    <input 
                      type="file" 
                      multiple 
                      className="hidden"
                      onChange={async (e) => {
                        const files = Array.from(e.target.files || []);
                        const tid = toast.loading('Uploading...');
                        try {
                          const newUrls = await Promise.all(files.map(async f => {
                            const fd = new FormData();
                            fd.append('file', f);
                            fd.append('folder', 'ecommerce/products');
                            const res = await fetch('/api/admin/upload', { method: 'POST', body: fd });
                            const data = await res.json();
                            return data.url;
                          }));
                          setProduct({...product, images: [...(product.images || []), ...newUrls]});
                          toast.success('Gallery updated', { id: tid });
                        } catch (err) { toast.error('Upload failed', { id: tid }); }
                      }}
                    />
                  </label>
                </div>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
