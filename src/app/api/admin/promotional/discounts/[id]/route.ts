import { NextRequest, NextResponse } from "next/server";
import { getAdminApiSession } from "@/lib/admin-session";
import { parsePopupInput, popupChanged } from "@/lib/popup-banner";
import { cleanCountryAmounts, cleanPaymentMethods } from "@/lib/coupon";
import { prisma } from "@/lib/prisma";
import { refreshOfferPrices } from "@/lib/revalidate-offers";

export const dynamic = "force-dynamic";

// Helper function to check admin authorization
async function checkAdminAuth() {
  const session = await getAdminApiSession();
  if (!session) {
    return null;
  }
  return session;
}

// Helper function to validate discount ID
function validateDiscountId(id: string) {
  if (!id || id.length !== 24) {
    return false;
  }
  return true;
}

// GET /api/admin/promotional/discounts/[id] - Get a single discount by ID
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await checkAdminAuth();
  if (!session) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { id } = await params;

  if (!validateDiscountId(id)) {
    return NextResponse.json({ error: "Invalid discount ID" }, { status: 400 });
  }

  try {
    const discount = await prisma.discount.findUnique({
      where: { id },
      include: {
        productDiscounts: {
          include: {
            product: {
              select: {
                id: true,
                name: true,
                price: true,
                discountPrice: true,
                mainImage: true,
              },
            },
          },
        },
        categoryDiscounts: {
          include: {
            category: {
              select: {
                id: true,
                name: true,
              },
            },
          },
        },
        banners: {
          select: {
            id: true,
            title: true,
            imageUrl: true,
            active: true,
          },
        },
        _count: {
          select: {
            productDiscounts: true,
            categoryDiscounts: true,
            banners: true,
          },
        },
      },
    });

    if (!discount) {
      return NextResponse.json({ error: "Discount not found" }, { status: 404 });
    }

    return NextResponse.json(discount);
  } catch (error) {
    console.error("Error fetching discount:", error);
    return NextResponse.json(
      { error: "Failed to fetch discount" },
      { status: 500 }
    );
  }
}

// PUT /api/admin/promotional/discounts/[id] - Update a discount
export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await checkAdminAuth();
  if (!session) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { id } = await params;

  if (!validateDiscountId(id)) {
    return NextResponse.json({ error: "Invalid discount ID" }, { status: 400 });
  }

  try {
    const body = await req.json();
    const {
      name,
      description,
      discountType,
      value,
      maxLimitAmount,
      countryMaxLimits,
      applyToAll,
      minimumOrderValue,
      startDate,
      endDate,
      maxUses,
      active,
      autoApply,
      showOnProductCard,
      uses,
      usageType,
      maxUsesPerUser,
      maxUsesPerOrder,
      productIds,
      categoryIds,
      brandIds,
      countries,
    } = body;
    // Codes are matched case-insensitively at checkout; store them uppercase.
    const code = body.code === undefined
      ? undefined
      : typeof body.code === "string" && body.code.trim() ? body.code.trim().toUpperCase() : null;

    // Check if discount exists
    const existingDiscount = await prisma.discount.findUnique({
      where: { id },
    });

    if (!existingDiscount) {
      return NextResponse.json({ error: "Discount not found" }, { status: 404 });
    }

    // Validate countries if provided
    const validCountries = ["AE", "KW", "BH", "SA", "OM", "QA"];
    if (countries && countries.length > 0) {
      const invalidCountries = countries.filter((c: string) => !validCountries.includes(c));
      if (invalidCountries.length > 0) {
        return NextResponse.json(
          { error: `Invalid countries: ${invalidCountries.join(", ")}` },
          { status: 400 }
        );
      }
    }

    // Validate value if provided
    if (value !== undefined) {
      const discountTypeToUse = discountType || existingDiscount.discountType;
      if (discountTypeToUse === "PERCENTAGE" && (value < 0 || value > 100)) {
        return NextResponse.json(
          { error: "Percentage value must be between 0 and 100" },
          { status: 400 }
        );
      }
      if (discountTypeToUse === "FIXED_AMOUNT" && value < 0) {
        return NextResponse.json(
          { error: "Fixed amount must be positive" },
          { status: 400 }
        );
      }
    }

    // Check if code is unique (if changing code)
    if (code && code !== existingDiscount.code) {
      const existingWithCode = await prisma.discount.findFirst({
        where: { code: { equals: code, mode: "insensitive" }, id: { not: id } },
      });
      if (existingWithCode) {
        return NextResponse.json(
          { error: "Discount code already exists" },
          { status: 400 }
        );
      }
    }

    // Parse dates if provided; an empty value clears the date
    const startDateObj = startDate ? new Date(startDate) : startDate === "" || startDate === null ? null : undefined;
    const endDateObj = endDate ? new Date(endDate) : endDate === "" || endDate === null ? null : undefined;

    // Validate date logic if both dates are provided
    if (startDateObj && endDateObj && startDateObj >= endDateObj) {
      return NextResponse.json(
        { error: "Start date must be before end date" },
        { status: 400 }
      );
    }

    // Prepare update data
    const updateData: any = {};
    if (code !== undefined) updateData.code = code;
    if (name !== undefined) updateData.name = name;
    if (description !== undefined) updateData.description = description;
    if (discountType !== undefined) updateData.discountType = discountType;
    if (value !== undefined) updateData.value = value;
    if (maxLimitAmount !== undefined) updateData.maxLimitAmount = maxLimitAmount;
    // Per-country amounts; null clears. MongoDB rejects Prisma.DbNull, so pass plain null.
    if (countryMaxLimits !== undefined) updateData.countryMaxLimits = cleanCountryAmounts(countryMaxLimits);
    if (body.countryValues !== undefined) {
      const countryValues = cleanCountryAmounts(body.countryValues);
      const typeToUse = discountType || existingDiscount.discountType;
      if (typeToUse === "PERCENTAGE" && countryValues && Object.values(countryValues).some((v) => v > 100)) {
        return NextResponse.json({ error: "A country's percentage cannot exceed 100" }, { status: 400 });
      }
      updateData.countryValues = countryValues;
    }
    if (body.paymentMethods !== undefined) updateData.paymentMethods = cleanPaymentMethods(body.paymentMethods);
    if (body.countryMinOrders !== undefined) updateData.countryMinOrders = cleanCountryAmounts(body.countryMinOrders);
    if (applyToAll !== undefined) updateData.applyToAll = applyToAll;
    if (minimumOrderValue !== undefined) updateData.minimumOrderValue = minimumOrderValue;
    if (startDateObj !== undefined) updateData.startDate = startDateObj;
    if (endDateObj !== undefined) updateData.endDate = endDateObj;
    if (maxUses !== undefined) updateData.maxUses = maxUses;
    if (active !== undefined) {
      updateData.active = active;
      updateData.status = active ? "ACTIVE" : "DRAFT";
      if (active && !existingDiscount.publishedAt) {
        updateData.publishedAt = new Date();
      }
    }
    if (autoApply !== undefined) updateData.autoApply = !!autoApply;
    if (showOnProductCard !== undefined) updateData.showOnProductCard = !!showOnProductCard;
    // A card code needs a code, and it is display-only: it never becomes a sale price.
    const finalCode = code !== undefined ? code : existingDiscount.code;
    if (!finalCode) updateData.showOnProductCard = false;
    else if (updateData.showOnProductCard ?? existingDiscount.showOnProductCard) updateData.autoApply = false;
    if (uses !== undefined) updateData.uses = uses;
    if (usageType !== undefined) updateData.usageType = usageType;
    if (maxUsesPerUser !== undefined) updateData.maxUsesPerUser = maxUsesPerUser;
    if (maxUsesPerOrder !== undefined) updateData.maxUsesPerOrder = maxUsesPerOrder;
    if (countries !== undefined) updateData.countries = countries.length > 0 ? countries : validCountries;
    if (brandIds !== undefined) updateData.brandIds = applyToAll ? [] : brandIds;

    // Popup banner (sent together by the discount form). A visible change gets
    // a new version so every visitor sees the new banner once.
    if (body.popupEnabled !== undefined) {
      const popup = parsePopupInput(body);
      if ("error" in popup) {
        return NextResponse.json({ error: popup.error }, { status: 400 });
      }
      Object.assign(updateData, popup.data);
      if (popup.data.popupEnabled && (popupChanged(existingDiscount, popup.data) || !existingDiscount.popupUpdatedAt)) {
        updateData.popupUpdatedAt = new Date();
      }
    }

    // Handle product connections if provided
    let productConnectDisconnect: any = undefined;
    if (productIds !== undefined) {
      productConnectDisconnect = {
        productDiscounts: {
          deleteMany: {}, // Remove all existing connections
          create: productIds.map((productId: string) => ({ productId })),
        },
      };
    }

    // Handle category connections if provided
    let categoryConnectDisconnect: any = undefined;
    if (categoryIds !== undefined) {
      categoryConnectDisconnect = {
        categoryDiscounts: {
          deleteMany: {}, // Remove all existing connections
          create: categoryIds.map((categoryId: string) => ({ categoryId })),
        },
      };
    }

    // Update the discount
    const updatedDiscount = await prisma.discount.update({
      where: { id },
      data: {
        ...updateData,
        ...productConnectDisconnect,
        ...categoryConnectDisconnect,
      },
      include: {
        productDiscounts: {
          include: {
            product: {
              select: {
                id: true,
                name: true,
              },
            },
          },
        },
        categoryDiscounts: {
          include: {
            category: {
              select: {
                id: true,
                name: true,
              },
            },
          },
        },
      },
    });
    await refreshOfferPrices();

    return NextResponse.json(updatedDiscount);
  } catch (error) {
    console.error("Error updating discount:", error);
    return NextResponse.json(
      { error: "Failed to update discount" },
      { status: 500 }
    );
  }
}

// DELETE /api/admin/promotional/discounts/[id] - Delete a discount
export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await checkAdminAuth();
  if (!session) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { id } = await params;

  if (!validateDiscountId(id)) {
    return NextResponse.json({ error: "Invalid discount ID" }, { status: 400 });
  }

  try {
    // Check if discount exists
    const existingDiscount = await prisma.discount.findUnique({
      where: { id },
    });

    if (!existingDiscount) {
      return NextResponse.json({ error: "Discount not found" }, { status: 404 });
    }
    const label = existingDiscount.code || existingDiscount.name;

    const [bannersUsingDiscount, usageCount] = await Promise.all([
      prisma.enhancedOfferBanner.count({ where: { discountId: id } }),
      prisma.discountUsage.count({ where: { discountId: id } }),
    ]);

    if (bannersUsingDiscount > 0) {
      return NextResponse.json(
        {
          error: `${label} is used by ${bannersUsingDiscount} offer banner${bannersUsingDiscount === 1 ? "" : "s"}`,
          bannersCount: bannersUsingDiscount,
          suggestion: "Deactivate the discount instead or update the banners first",
        },
        { status: 409 }
      );
    }

    // Used codes are archived, not removed: redemptions are order history and
    // power once-per-customer limits (e.g. the welcome code). Archived codes are
    // off everywhere (checkout, product-card chips, popups) and hidden from the
    // default admin list; they stay under the "Archived" filter.
    if (usageCount > 0) {
      await prisma.discount.update({
        where: { id },
        data: { active: false, status: "ARCHIVED", popupEnabled: false, autoApply: false, showOnProductCard: false },
      });
      await refreshOfferPrices();
      return NextResponse.json(
        {
          message: `${label} archived - used on ${usageCount} order${usageCount === 1 ? "" : "s"}, so it's kept for order history`,
          archived: true,
          usageCount,
        },
        { status: 200 }
      );
    }

    // MongoDB relations don't cascade: product/category links block the delete
    // unless removed first. Offer sections only hold the id, so unlink them.
    await prisma.$transaction([
      prisma.productDiscount.deleteMany({ where: { discountId: id } }),
      prisma.categoryDiscount.deleteMany({ where: { discountId: id } }),
      prisma.offerSection.updateMany({ where: { discountId: id }, data: { discountId: null } }),
      prisma.discount.delete({ where: { id } }),
    ]);
    await refreshOfferPrices();

    return NextResponse.json(
      { message: `${label} deleted` },
      { status: 200 }
    );
  } catch (error: any) {
    // A second delete request that arrives while the first is finishing
    if (error?.code === "P2025") {
      return NextResponse.json({ message: "Discount already deleted" }, { status: 200 });
    }
    // Two deletes ran at the same moment and MongoDB let only one of them write
    if (error?.code === "P2034") {
      return NextResponse.json({ error: "This discount is already being deleted. Refresh the list." }, { status: 409 });
    }
    console.error("Error deleting discount:", error);
    return NextResponse.json(
      { error: "Failed to delete discount", detail: error instanceof Error ? error.message.slice(0, 200) : undefined },
      { status: 500 }
    );
  }
}