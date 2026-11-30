import { prisma } from '@/lib/prisma';
import { getAdminApiSession } from '@/lib/admin-session';
import { z } from 'zod';
import { uploadFromUrl } from '@/lib/storage';
import { revalidatePath } from 'next/cache';
import { bustHomepageCache } from '@/lib/products';
import { syncOfferPrices } from '@/lib/offer-prices';
import { clearProductCache } from '@/lib/optimized-products';
import { resolveBrandId } from '@/lib/brand-utils';
import { uniqueProductSlug } from '@/lib/product-slug';
import { getCurrencyForCountry } from '@/lib/countries';

const UpdateSchema = z.object({
  name: z.string().optional(),
  title: z.string().optional(),
  slug: z.string().optional(),
  sku: z.string().nullable().optional(),
  description: z.string().nullable().optional(),
  shortDescription: z.string().nullable().optional(),
  benefits: z.string().nullable().optional(),
  ingredients: z.string().nullable().optional(),
  howToUse: z.string().nullable().optional(),
  price: z.number().optional(),
  discountPrice: z.number().optional(),
  active: z.boolean().optional(),
  stockQuantity: z.number().optional(),
  dubaiStock: z.number().optional(),
  kuwaitStock: z.number().optional(),
  hot: z.boolean().optional(),
  trending: z.boolean().optional(),
  clearanceSale: z.boolean().optional(),
  promotion: z.boolean().optional(),
  brandName: z.string().optional(),
  categoryIds: z.array(z.string()).optional(),
  skinToneIds: z.array(z.string()).optional(),
  skinConcernIds: z.array(z.string()).optional(),
  subCategoryId: z.string().nullable().optional(),
  images: z.union([z.string(), z.array(z.string())]).optional(),
  mainImage: z.string().nullable().optional(),
  variants: z.any().optional(),
  tags: z.array(z.string()).optional(),
  weight: z.number().optional(),
  weightUnit: z.string().optional(),
  deliveryFeeOption: z.string().optional(),
  vatOption: z.string().optional(),
  countryPrices: z.array(z.object({
    country: z.string(),
    price: z.number(),
    currency: z.string().optional(),
    active: z.boolean().optional(),
  })).optional(),
});

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await getAdminApiSession();
  if (!session) {
    return new Response('Unauthorized', { status: 401 });
  }
  const product = await prisma.product.findUnique({
    where: { id: id },
    include: {
      brand: { select: { name: true } },
      subCategory: { select: { name: true, id: true } },
      productCategories: { include: { category: { select: { name: true, id: true } } } },
      productSkinTones: { include: { skinTone: { select: { name: true, id: true, hexColor: true } } } },
      productSkinConcerns: { include: { skinConcern: { select: { name: true, id: true } } } },
      countryPrices: true,
      storeInventories: {
        include: {
          store: { select: { code: true, name: true } }
        }
      },
    },
  });
  if (!product) return new Response('Not found', { status: 404 });
  
  // Transform the response to include categories and skin tones as arrays
  const transformedProduct = {
    ...product,
    categories: product.productCategories.map((pc: any) => pc.category),
    skinTones: product.productSkinTones.map((ps: any) => ps.skinTone),
    skinConcerns: product.productSkinConcerns.map((sc: any) => sc.skinConcern),
  };
  
  return new Response(JSON.stringify(transformedProduct), { headers: { 'Content-Type': 'application/json' } });
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await getAdminApiSession();
  if (!session) {
    return new Response('Unauthorized', { status: 401 });
  }
  try {
    let data: any;
    const contentType = request.headers.get('content-type') ?? '';
    if (contentType.includes('application/json')) {
      data = await request.json();
    } else {
      const form = await request.formData();
      data = Object.fromEntries(form.entries());
    }
    
    // Pre-process to convert string numbers to actual numbers
    if (data.price) data.price = Number(data.price);
    if (data.discountPrice) data.discountPrice = Number(data.discountPrice);
    if (data.stockQuantity) data.stockQuantity = Number(data.stockQuantity);
    if (data.dubaiStock !== undefined && data.dubaiStock !== null) data.dubaiStock = Number(data.dubaiStock);
    if (data.kuwaitStock !== undefined && data.kuwaitStock !== null) data.kuwaitStock = Number(data.kuwaitStock);
    if (data.dubaiStock !== undefined || data.kuwaitStock !== undefined) {
      data.stockQuantity = (Number(data.dubaiStock) || 0) + (Number(data.kuwaitStock) || 0);
    }
    if (data.weight) data.weight = Number(data.weight);
    if (data.countryPrices && Array.isArray(data.countryPrices)) {
      data.countryPrices = data.countryPrices.map((cp: any) => ({
        ...cp,
        price: typeof cp.price === 'string' ? parseFloat(cp.price) : (Number(cp.price) || 0),
        active: true
      }));
    }
    
    const parsed = UpdateSchema.safeParse(data);
    if (!parsed.success) {
      console.error('PRODUCT_UPDATE_VALIDATION_ERROR:', parsed.error.format());
      const issue = parsed.error.issues[0];
      const reason = issue ? `${issue.path.join('.')}: ${issue.message}` : 'Invalid payload';
      return new Response(JSON.stringify({ error: reason, details: parsed.error.format() }), { status: 400, headers: { 'Content-Type': 'application/json' } });
    }
    // normalize features if provided as string
    if (typeof (parsed.data as any).features === 'string') {
      (parsed.data as any).features = ((parsed.data as any).features as string).split(',').map((s: string) => s.trim()).filter((s: string) => s);
    }
    const updates: any = {};
    const productName = parsed.data.name ?? (parsed.data as any).title;
    if (typeof productName !== 'undefined') {
      updates.name = productName;
    }
    // Check unique fields before anything is written: relations and prices are
    // saved before the product row, so a late failure would leave a half-saved edit.
    const existing = await prisma.product.findUnique({ where: { id }, select: { slug: true } });
    if (!existing) {
      return new Response(JSON.stringify({ error: 'Product not found' }), { status: 404, headers: { 'Content-Type': 'application/json' } });
    }
    const conflict = (error: string) =>
      new Response(JSON.stringify({ error }), { status: 409, headers: { 'Content-Type': 'application/json' } });

    if (productName && (await prisma.product.findFirst({ where: { name: productName, NOT: { id } }, select: { id: true } }))) {
      return conflict('Another product already has this name.');
    }

    if (parsed.data.slug) {
      if (parsed.data.slug !== existing.slug && (await prisma.product.findFirst({ where: { slug: parsed.data.slug, NOT: { id } }, select: { id: true } }))) {
        return conflict('Another product already uses this URL slug.');
      }
      updates.slug = parsed.data.slug;
    } else if (productName && !existing.slug) {
      // Only generate a slug if the product doesn't have one yet (keep existing slugs stable)
      updates.slug = await uniqueProductSlug(productName);
    }

    if (typeof parsed.data.sku !== 'undefined') updates.sku = parsed.data.sku || null;
    if (typeof parsed.data.description !== 'undefined') updates.description = parsed.data.description;
    if (typeof parsed.data.shortDescription !== 'undefined') updates.shortDescription = parsed.data.shortDescription;
    if (typeof parsed.data.benefits !== 'undefined') updates.benefits = parsed.data.benefits;
    if (typeof parsed.data.ingredients !== 'undefined') updates.ingredients = parsed.data.ingredients;
    if (typeof parsed.data.howToUse !== 'undefined') updates.howToUse = parsed.data.howToUse;
    if (typeof parsed.data.price !== 'undefined') updates.price = parsed.data.price;
    if (typeof parsed.data.discountPrice !== 'undefined') updates.discountPrice = parsed.data.discountPrice;
    if (typeof parsed.data.active !== 'undefined') updates.active = parsed.data.active;
    if (typeof parsed.data.hot !== 'undefined') updates.hot = parsed.data.hot;
    if (typeof (parsed.data as any).trending !== 'undefined') updates.trending = (parsed.data as any).trending;
    if (typeof (parsed.data as any).clearanceSale !== 'undefined') updates.clearanceSale = (parsed.data as any).clearanceSale;
    if (typeof (parsed.data as any).promotion !== 'undefined') updates.promotion = (parsed.data as any).promotion;
    if (typeof parsed.data.stockQuantity !== 'undefined') updates.stockQuantity = parsed.data.stockQuantity;
    if (typeof parsed.data.weight !== 'undefined') updates.weight = parsed.data.weight;
    if (typeof parsed.data.weightUnit !== 'undefined') updates.weightUnit = parsed.data.weightUnit;
    // Copy any pasted image links into Railway storage
    if (parsed.data.images !== undefined) {
      const urls = Array.isArray(parsed.data.images) ? parsed.data.images : [parsed.data.images];
      updates.images = await Promise.all(urls.map((u: string) => uploadFromUrl(u)));
    }

    // An empty mainImage means it was removed: fall back to the first gallery image
    if (parsed.data.mainImage !== undefined) {
      updates.mainImage = parsed.data.mainImage
        ? await uploadFromUrl(parsed.data.mainImage)
        : (updates.images?.[0] ?? null);
    }

    if (parsed.data.variants !== undefined) {
      const v = parsed.data.variants;
      if (typeof v === 'string') {
        try { updates.variants = JSON.parse(v); } catch { updates.variants = v; }
      } else {
        updates.variants = v;
      }
    }
    if (parsed.data.brandName !== undefined) {
      updates.brandId = await resolveBrandId(parsed.data.brandName);
    }
    if (parsed.data.subCategoryId !== undefined) {
      updates.subCategoryId = parsed.data.subCategoryId || null;
    }

    // Handle category IDs (many-to-many)
    if (parsed.data.categoryIds !== undefined) {
      const categoryIds = parsed.data.categoryIds.filter(id => id.trim());
      const validCategoryIds = categoryIds.length > 0
        ? (await prisma.category.findMany({ where: { id: { in: categoryIds } }, select: { id: true } })).map(c => c.id)
        : [];
      // Delete existing relations
      await prisma.productCategory.deleteMany({ where: { productId: id } });
      // Create new relations
      if (validCategoryIds.length > 0) {
        await prisma.productCategory.createMany({
          data: validCategoryIds.map(categoryId => ({
            productId: id,
            categoryId
          }))
        });
      }
    }

    // Handle skin tone IDs (many-to-many)
    if (parsed.data.skinToneIds !== undefined) {
      const skinToneIds = parsed.data.skinToneIds.filter(id => id.trim());
      const validSkinToneIds = skinToneIds.length > 0
        ? (await prisma.skinTone.findMany({ where: { id: { in: skinToneIds } }, select: { id: true } })).map((s: any) => s.id)
        : [];
      // Delete existing relations
      await prisma.productSkinTone.deleteMany({ where: { productId: id } });
      // Create new relations
      if (validSkinToneIds.length > 0) {
        await prisma.productSkinTone.createMany({
          data: validSkinToneIds.map(skinToneId => ({
            productId: id,
            skinToneId
          }))
        });
      }
    }

    // Handle skin concern IDs (many-to-many)
    if (parsed.data.skinConcernIds !== undefined) {
      const skinConcernIds = parsed.data.skinConcernIds.filter((id: string) => id.trim());
      const validSkinConcernIds = skinConcernIds.length > 0
        ? (await prisma.skinConcern.findMany({ where: { id: { in: skinConcernIds } }, select: { id: true } })).map((s: any) => s.id)
        : [];
      // Delete existing relations
      await prisma.productSkinConcern.deleteMany({ where: { productId: id } });
      // Create new relations
      if (validSkinConcernIds.length > 0) {
        await prisma.productSkinConcern.createMany({
          data: validSkinConcernIds.map(concernId => ({
            productId: id,
            skinConcernId: concernId
          }))
        });
      }
    }

    // Handle tags
    if (parsed.data.tags !== undefined) {
      updates.tags = parsed.data.tags;
    }

    if (parsed.data.deliveryFeeOption !== undefined) {
      updates.deliveryFeeOption = parsed.data.deliveryFeeOption;
    }

    if (parsed.data.vatOption !== undefined) {
      updates.vatOption = parsed.data.vatOption;
    }

    // Handle country prices. Rows are updated in place, never recreated, so each
    // country's sale price (discountPrice / manualDiscountPrice) survives an edit.
    if (parsed.data.countryPrices !== undefined) {
      const countryPrices = parsed.data.countryPrices.map(cp => ({ ...cp, country: cp.country.toUpperCase() }));

      await prisma.countryPrice.deleteMany({
        where: { productId: id, country: { notIn: countryPrices.map(cp => cp.country) } },
      });

      await Promise.all(
        countryPrices.map(cp => {
          const values = {
            price: cp.price,
            currency: cp.currency || getCurrencyForCountry(cp.country) || 'USD',
            active: cp.active !== false,
          };
          return prisma.countryPrice.upsert({
            where: { productId_country: { productId: id, country: cp.country } },
            update: values,
            create: { productId: id, country: cp.country, ...values },
          });
        })
      );
    }

    // Remove category/skinTone related fields from updates (handled above)
    delete updates.categoryId;
    delete updates.skinToneId;

    if (Object.keys(updates).length === 0 && parsed.data.categoryIds === undefined && parsed.data.skinToneIds === undefined && parsed.data.skinConcernIds === undefined) {
      return new Response(JSON.stringify({ error: 'No fields to update' }), { status: 400, headers: { 'Content-Type': 'application/json' } });
    }
    const updated = await prisma.product.update({ where: { id: id }, data: updates });

    // Dual store inventory update (Dubai & Kuwait)
    if (parsed.data.dubaiStock !== undefined || parsed.data.kuwaitStock !== undefined) {
      try {
        const effPrice = (typeof parsed.data.price === 'number' ? parsed.data.price : (updated.price ?? 0)) - 
                         (typeof parsed.data.discountPrice === 'number' ? parsed.data.discountPrice : (updated.discountPrice || 0));
        
        if (parsed.data.dubaiStock !== undefined) {
          const uaeStore = await prisma.store.findFirst({ where: { code: 'UAE' } });
          if (uaeStore) {
            await prisma.storeInventory.upsert({
              where: { storeId_productId: { storeId: uaeStore.id, productId: id } },
              update: { quantity: Number(parsed.data.dubaiStock) || 0, price: effPrice },
              create: { storeId: uaeStore.id, productId: id, quantity: Number(parsed.data.dubaiStock) || 0, price: effPrice }
            });
          }
        }

        if (parsed.data.kuwaitStock !== undefined) {
          const kuwStore = await prisma.store.findFirst({ where: { OR: [{ code: 'KUW' }, { code: 'KUWAIT' }] } });
          if (kuwStore) {
            await prisma.storeInventory.upsert({
              where: { storeId_productId: { storeId: kuwStore.id, productId: id } },
              update: { quantity: Number(parsed.data.kuwaitStock) || 0, price: effPrice },
              create: { storeId: kuwStore.id, productId: id, quantity: Number(parsed.data.kuwaitStock) || 0, price: effPrice }
            });
          }
        }
      } catch (invErr) {
        console.error('STORE_INVENTORY_UPDATE_ERROR:', invErr);
      }
    }

    try {
      await prisma.auditLog.create({
        data: {
          action: 'UPDATE_PRODUCT',
          actorId: (session.user as any).id,
          subjectId: id,
          details: JSON.stringify(updates),
        },
      });
    } catch {
      // ignore audit log failures for now
    }

    // Prices may have changed above: re-apply live auto-apply offers (price, brand or category may have changed).
    await syncOfferPrices({ productIds: [id] }).catch((e) => console.error('[offer-prices] sync failed:', e));

    bustHomepageCache();
    revalidatePath('/');
    revalidatePath('/offers');
    revalidatePath('/products');
    revalidatePath(`/products/${id}`);
    await clearProductCache(id);
    
    return new Response(JSON.stringify(updated), { status: 200, headers: { 'Content-Type': 'application/json' } });
  } catch (e: any) {
    console.error('PRODUCT_UPDATE_FATAL:', e);
    return new Response(JSON.stringify({ error: e?.message || 'Server error' }), { status: 500, headers: { 'Content-Type': 'application/json' } });
  }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await getAdminApiSession();
  
  if (!session) {
    return new Response('Unauthorized', { status: 401 });
  }

  try {
    // First, check if product exists and admin has access to it
    const product = await prisma.product.findUnique({
      where: { id },
      include: {
        store: true,
        storeInventories: true,
        countryPrices: true,
      }
    });

    if (!product) {
      return new Response(JSON.stringify({ error: 'Product not found' }), { status: 404, headers: { 'Content-Type': 'application/json' } });
    }

    // Check store access - admin can only delete products from stores they have access to
    // For now, we'll allow deletion if admin has appropriate role
    // In a more complex system, you might want to check store access via getAdminStoreAccess()

    // Delete related records first (to maintain referential integrity)
    await prisma.storeInventory.deleteMany({
      where: { productId: id }
    });

    await prisma.countryPrice.deleteMany({
      where: { productId: id }
    });

    // Delete the product
    await prisma.product.delete({
      where: { id }
    });

    // Create audit log
    try {
      await prisma.auditLog.create({
        data: {
          action: 'DELETE_PRODUCT',
          actorId: (session.user as any).id,
          subjectId: id,
          details: `Product "${product.name}" (ID: ${id}) deleted by ${(session.user as any).email}`,
        },
      });
    } catch (auditError) {
      console.error('Failed to create audit log:', auditError);
      // Continue even if audit log fails
    }

    bustHomepageCache();
    revalidatePath('/');
    revalidatePath('/offers');
    revalidatePath('/products');
    revalidatePath(`/products/${id}`);
    await clearProductCache(id);
    
    return new Response(JSON.stringify({
      success: true,
      message: 'Product deleted successfully',
      deletedProduct: { id, name: product.name }
    }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' }
    });

  } catch (error) {
    console.error('PRODUCT_DELETE_ERROR:', error);
    
    // Handle specific errors
    let errorMessage = 'Failed to delete product';
    let statusCode = 500;
    
    if (error instanceof Error) {
      if (error.message.includes('Foreign key constraint')) {
        errorMessage = 'Cannot delete product because it is referenced in other records';
        statusCode = 409; // Conflict
      }
    }

    return new Response(JSON.stringify({
      error: errorMessage,
      details: process.env.NODE_ENV === 'development' ? (error instanceof Error ? error.message : String(error)) : undefined
    }), {
      status: statusCode,
      headers: { 'Content-Type': 'application/json' }
    });
  }
}
