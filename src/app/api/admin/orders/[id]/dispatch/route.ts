/**
 * POST /api/admin/orders/[id]/dispatch
 * Body: { courier: "naqel" | "aramex", weight?: number, length?: number, width?: number, height?: number }
 *
 * Dispatches an order to the selected courier, saves the AWB/tracking code,
 * and updates the order status to IN_TRANSIT.
 */

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getAdminApiSession } from "@/lib/admin-session";
import { createNaqelShipment } from "@/services/shipping/naqel-api";
import { OrderStatus } from "@prisma/client";
import { getOrderNumber, formatOrderNumber } from "@/lib/order-number";
import { aramexRecipientFromOrder } from "@/lib/shipping/aramex";

// ─── Country code helpers ─────────────────────────────────────────────────────
const ISO_MAP: Record<string, string> = {
  AE: "ARE", "UNITED ARAB EMIRATES": "ARE", "UAE": "ARE",
  SA: "SAU", "SAUDI ARABIA": "SAU", "KSA": "SAU",
  KW: "KWT", "KUWAIT": "KWT",
  BH: "BHR", "BAHRAIN": "BHR",
  QA: "QAT", "QATAR": "QAT",
  OM: "OMN", "OMAN": "OMN",
  US: "USA", "UNITED STATES": "USA", "USA": "USA",
  GB: "GBR", "UNITED KINGDOM": "GBR", "UK": "GBR",
  DE: "DEU", "GERMANY": "DEU",
  FR: "FRA", "FRANCE": "FRA",
  IN: "IND", "INDIA": "IND",
  PK: "PAK", "PAKISTAN": "PAK",
  EG: "EGY", "EGYPT": "EGY",
  JO: "JOR", "JORDAN": "JOR",
  LB: "LBN", "LEBANON": "LBN",
  TR: "TUR", "TURKEY": "TUR",
  PH: "PHL", "PHILIPPINES": "PHL",
  BD: "BGD", "BANGLADESH": "BGD",
};

function toIso3(code: string): string {
  if (!code) return "ARE";
  const upper = code.trim().toUpperCase();
  if (upper.length === 3 && Object.values(ISO_MAP).includes(upper)) return upper;
  return ISO_MAP[upper] || "ARE"; // Always return a valid 3-letter ISO code to prevent Naqel API crash
}

function sanitizePhone(phone: string | undefined | null): string {
  if (!phone) return "0000000000";
  // Keep only digits and the '+' sign
  const cleaned = phone.replace(/[^\d+]/g, "");
  return cleaned || "0000000000";
}

/**
 * Truncates address to max 100 characters for Address1 (GNTEQ requirement).
 * Address2 is used as overflow but may not print on label.
 * Address3 is ignored (not reflected on label).
 */
function splitAddress(address: string): { line1: string; line2: string } {
  if (!address) return { line1: "N/A", line2: "" };
  
  const trimmed = address.trim();
  
  // Address1: max 100 chars (hard truncation per GNTEQ spec)
  const line1 = trimmed.length > 100 ? trimmed.substring(0, 100) : trimmed;
  
  // Address2: overflow from Address1 (may not print on label)
  const line2 = trimmed.length > 100 ? trimmed.substring(100) : "";
  
  return { line1, line2 };
}

// ─── Aramex helper ────────────────────────────────────────────────────────────
async function dispatchAramex(order: any, dimensions: any) {
  const shipping = order.shippingAddress || order.billingAddress || {};
  // Reads both stored address shapes (fullName/street_road/city_name and first_name/address_1/city).
  const recipient = aramexRecipientFromOrder({ email: order.email, shippingAddress: shipping });
  const name = recipient.recipientName !== "Customer" ? recipient.recipientName : order.user?.name || "Customer";
  const customerPhone = sanitizePhone(recipient.recipientPhone || order.user?.phone);
  const shipperCountry = process.env.ARAMEX_SHIPPER_COUNTRY || "AE";
  const destination = recipient.recipientCountry.slice(0, 2);
  const domestic = destination === shipperCountry;
  const isCod = order.paymentMethod === "cod" && (order.total || 0) > 0;
  // Aramex's JSON service only reads WCF dates ("/Date(ms)/"), not ISO strings.
  const wcfDate = (ms: number) => `/Date(${ms})/`;

  const payload = {
    ClientInfo: {
      AccountCountryCode: process.env.ARAMEX_COUNTRYCODE || "AE",
      AccountEntity: process.env.ARAMEX_ENTITY || "DXB",
      AccountNumber: process.env.ARAMEX_ACCOUNT_NUMBER,
      AccountPin: process.env.ARAMEX_ACCOUNT_PIN,
      UserName: process.env.ARAMEX_USER_NAME,
      Password: process.env.ARAMEX_PASSWORD,
      Version: "v1.0",
      Source: 24,
    },
    LabelInfo: { ReportID: 9201, ReportType: "RPT" },
    Shipments: [
      {
        Shipper: {
          Reference1: getOrderNumber(order.id),
          AccountNumber: process.env.ARAMEX_ACCOUNT_NUMBER,
          PartyAddress: {
            Line1: process.env.ARAMEX_SHIPPER_ADDRESS || "Office 405, Al Diyafa Center",
            City: process.env.ARAMEX_SHIPPER_CITY || "Dubai",
            CountryCode: shipperCountry,
          },
          Contact: {
            PersonName: process.env.ARAMEX_SHIPPER_NAME || "SHANFA STORE",
            PhoneNumber1: process.env.ARAMEX_SHIPPER_PHONE || "+971000000000",
            EmailAddress: process.env.ARAMEX_SHIPPER_EMAIL || "info@shanfaglobal.com",
          },
        },
        Consignee: {
          Reference1: getOrderNumber(order.id),
          PartyAddress: {
            Line1: recipient.recipientAddress || "N/A",
            Line2: "",
            City: recipient.recipientCity || "N/A",
            PostCode: shipping.postalCode || shipping.postcode || "",
            CountryCode: destination,
          },
          Contact: {
            PersonName: name,
            PhoneNumber1: customerPhone,
            CellPhone: customerPhone,
            EmailAddress: recipient.recipientEmail || order.user?.email || "customer@example.com",
          },
        },
        ShippingDateTime: wcfDate(Date.now()),
        DueDate: wcfDate(Date.now() + 86_400_000),
        Details: {
          Dimensions: {
            Length: dimensions.length,
            Width: dimensions.width,
            Height: dimensions.height,
            Unit: "CM",
          },
          ActualWeight: { Value: dimensions.weight, Unit: "KG" },
          ProductGroup: domestic ? "DOM" : "EXP",
          ProductType: domestic ? "ONP" : "PPX",
          PaymentType: "P",
          Services: isCod ? "CODS" : "",
          NumberOfPieces: 1,
          DescriptionOfGoods: "Skincare / Beauty Products",
          GoodsOriginCountry: "AE",
          CustomsValueAmount: { CurrencyCode: order.currency?.toUpperCase() || "AED", Value: order.total || 0 },
          CollectAmount: { CurrencyCode: "AED", Value: 0 },
          InsuranceAmount: { CurrencyCode: "AED", Value: 0 },
          CashOnDeliveryAmount: isCod
            ? { CurrencyCode: order.currency?.toUpperCase() || "AED", Value: order.total }
            : null,
        },
      },
    ],
  };

  const baseUrl = process.env.ARAMEX_USE_DEV === "true"
    ? "https://ws.dev.aramex.net"
    : "https://ws.aramex.net";

  const res = await fetch(`${baseUrl}/ShippingAPI.V2/Shipping/Service_1_0.svc/json/CreateShipments`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(30_000),
  });

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Aramex API error (${res.status}): ${err}`);
  }

  const data = await res.json();

  const failedShipment = data.Shipments?.find((s: any) => s?.HasErrors);
  if (data.HasErrors || failedShipment) {
    const msgs = [...(data.Notifications || []), ...(failedShipment?.Notifications || [])]
      .map((n: any) => n.Message)
      .join(", ");
    throw new Error(`Aramex rejected shipment: ${msgs}`);
  }

  const shipment = data.Shipments?.[0];
  if (!shipment?.ID) {
    throw new Error(`Aramex returned no shipment ID: ${JSON.stringify(data)}`);
  }

  return {
    trackingCode: shipment.ID,
    trackingUrl: `https://www.aramex.com/track/results?ShipmentNumber=${shipment.ID}`,
    labelUrl: shipment.ShipmentLabel?.LabelURL || null,
    raw: data,
  };
}

// ─── Naqel helper ────────────────────────────────────────────────────────────
async function dispatchNaqel(order: any, dimensions: any) {
  const shipping = order.shippingAddress || order.billingAddress || {};
  const name = shipping.first_name
    ? `${shipping.first_name} ${shipping.last_name || ""}`.trim()
    : order.user?.name || "Customer";

  const countryIso3 = toIso3(shipping.country || "AE");
  const customerPhone = sanitizePhone(shipping.phone || order.user?.phone);

  const numTotal = Number(order.total) || 10;
  const codValue = order.paymentMethod?.toLowerCase() === "cod" ? numTotal : 0;

  // Address splitting logic (Max 100 chars for line1 per GNTEQ spec)
  const fullStreet = `${shipping.address_1 || "N/A"}${shipping.address_2 ? " " + shipping.address_2 : ""}`.trim();
  const { line1, line2 } = splitAddress(fullStreet);

  // Dynamic weight calculation (do not trust order.totalWeight if it's 0)
  let calculatedWeight = 0;
  order.items.forEach((item: any) => {
    // Fallback to 0.5kg per item if weight is missing
    const itemWeight = Number(item.product?.weight) || 0.5;
    calculatedWeight += itemWeight * (item.quantity || 1);
  });
  
  const finalWeight = dimensions.weight || calculatedWeight || 1;

  const result = await createNaqelShipment({
    descriptionOfGoods: "Cosmetics & Skincare",
    numberOfPieces: "1",
    cod: codValue,
    customsDeclaredValue: numTotal,
    customsDeclaredValueCurrency: order.currency?.toUpperCase() || "AED",
    reference: {
      shipperReference1: getOrderNumber(order.id),
      shipperNote1: `Order ${formatOrderNumber(order.id)}`,
    },
    consignee: {
      consigneeContact: {
        personName: name,
        companyName: "",
        phoneNumber1: customerPhone,
        phoneNumber2: customerPhone,
        cellPhone: customerPhone,
        emailAddress: shipping.email || order.user?.email || "customer@example.com",
        type: "Individual",
        civilId: "",
      },
      consigneeAddress: {
        countryCode: countryIso3,
        city: shipping.city || "Dubai",
        // Naqel District field for Area names
        district: shipping.state || shipping.city || "Dubai",
        line1: line1,
        line2: line2,
        // line3 ignored per GNTEQ spec (not reflected on label)
        postCode: shipping.postcode || "",
        longitude: "",
        latitude: "",
        locationCode1: "",
        locationCode2: "",
        locationCode3: "",
        shortAddress: "",
      },
    },
    shipper: {
      shipperAddress: {
        countryCode: process.env.NAQEL_SHIPPER_COUNTRY || "ARE", 
        city: process.env.NAQEL_SHIPPER_CITY || "Dubai",
        line1: process.env.NAQEL_SHIPPER_ADDRESS || "Office 405, Al Diyafa Center",
        line2: "",
        line3: "",
        postCode: "",
        longitude: "",
        latitude: "",
        locationCode1: "",
        locationCode2: "",
        locationCode3: "",
      },
      shipperContact: {
        personName: process.env.NAQEL_SHIPPER_NAME || "SHANFA STORE",
        companyName: "Al Shanfa General Trading Co.",
        phoneNumber1: sanitizePhone(process.env.NAQEL_SHIPPER_PHONE),
        phoneNumber2: sanitizePhone(process.env.NAQEL_SHIPPER_PHONE),
        cellPhone: sanitizePhone(process.env.NAQEL_SHIPPER_PHONE),
        emailAddress: process.env.NAQEL_SHIPPER_EMAIL || "info@shanfaglobal.com",
        type: "shipment",
      },
    },
    items: order.items.map((item: any) => ({
      quantity: item.quantity,
      weight: { unit: 1, value: Number(item.product?.weight) || 0.5 },
      customsValue: { currencyCode: order.currency?.toUpperCase() || "AED", value: Number(item.unitPrice) || 10 },
      goodsDescription: item.product?.name || "Skincare Product",
      comments: "",
      reference: "",
      commodityCode: "33049900", // Cosmetics HS Code
      countryOfOrigin: "ARE",
      packageType: "Box",
      containsDangerousGoods: false,
    })),
    shipmentWeight: {
      value: finalWeight,
      weightUnit: 1,
      length: Number(dimensions.length) || 20,
      width: Number(dimensions.width) || 15,
      height: Number(dimensions.height) || 10,
      dimensionUnit: 1,
    },
    includeLabel: true,
    includeOfficeDetails: true,
  });

  const shipment = Array.isArray(result) ? result[0] : result;
  const awb = shipment?.airwaybill || shipment?.airwaybillNumber || shipment?.AWBNumber || shipment?.awb;

  if (!awb) {
    throw new Error(`Naqel returned no AWB: ${JSON.stringify(result)}`);
  }

  // Validate that waybill starts with 511 (GNTEQ Shipping Engine)
  if (!awb.startsWith("511")) {
    console.warn(`[Naqel] Warning: AWB ${awb} does not start with 511. Legacy 803 prefix detected.`);
  }

  return {
    trackingCode: awb,
    trackingUrl: `https://www.naqelexpress.com/tracking?tracking_number=${awb}`,
    labelUrl: shipment?.labelDownloadUrl || null,
    raw: result,
  };
}

// ─── Route handler ────────────────────────────────────────────────────────────
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;

  const session = await getAdminApiSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await req.json();
  const { courier, weight: bodyWeight, length = 20, width = 15, height = 10 } = body;

  if (!courier || !["naqel", "aramex", "shanfa"].includes(courier)) {
    return NextResponse.json(
      { error: "courier must be 'naqel', 'aramex', or 'shanfa'" },
      { status: 400 }
    );
  }

  // Load order with product weights
  const order = await (prisma as any).order.findUnique({
    where: { id },
    include: {
      items: { include: { product: { select: { name: true, weight: true } } } },
      user: { select: { name: true, email: true } },
      shipment: true,
    },
  });

  if (!order) {
    return NextResponse.json({ error: "Order not found" }, { status: 404 });
  }

  // Calculate dynamic weight if not provided
  let calculatedWeight = 0;
  order.items.forEach((item: any) => {
    calculatedWeight += (Number(item.product?.weight) || 0.5) * (item.quantity || 1);
  });

  const weight = bodyWeight !== undefined ? bodyWeight : (order.totalWeight || calculatedWeight || 1);
  const dimensions = { weight, length, width, height };

  try {
    let dispatchResult: { trackingCode: string; trackingUrl: string; labelUrl: string | null; raw: any };

    if (courier === "naqel") {
      dispatchResult = await dispatchNaqel(order, dimensions);
    } else if (courier === "aramex") {
      dispatchResult = await dispatchAramex(order, dimensions);
    } else {
      // Shanfa Local Delivery
      const trackingCode = `SHF-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`;
      dispatchResult = {
        trackingCode,
        trackingUrl: `https://www.shanfaglobal.com/track?id=${trackingCode}`,
        labelUrl: null,
        raw: { local: true }
      };
    }

    // Update shipment record and tracking status in MongoDB
    const courierName = courier === "naqel" ? "Naqel Express" : courier === "aramex" ? "Aramex" : "Shanfa Delivery";
    const shipmentData = {
      courier: courierName,
      trackingCode: dispatchResult.trackingCode,
      trackingUrl: dispatchResult.trackingUrl,
      status: "Shipped", // Initial status
    };

    if (order.shipment) {
      await (prisma as any).shipment.update({
        where: { orderId: id },
        data: shipmentData,
      });
    } else {
      await (prisma as any).shipment.create({
        data: { orderId: id, ...shipmentData },
      });
    }

    // Advance order status → IN_TRANSIT
    const canAdvance = [
      "ORDER_RECEIVED", "ORDER_CONFIRMED", "PROCESSING", "READY_FOR_PICKUP",
    ].includes(order.status);
    
    if (canAdvance) {
      await (prisma as any).order.update({
        where: { id },
        data: { 
          status: OrderStatus.IN_TRANSIT,
          trackingId: dispatchResult.trackingCode,
          trackingUrl: dispatchResult.trackingUrl
        },
      });
    }

    return NextResponse.json({
      ok: true,
      courier: courierName,
      trackingCode: dispatchResult.trackingCode,
      trackingUrl: dispatchResult.trackingUrl,
      labelUrl: dispatchResult.labelUrl,
      message: `Order dispatched via ${courierName} ✅`,
    });
  } catch (err: any) {
    console.error(`[dispatch/${courier}] error:`, err);
    return NextResponse.json(
      { ok: false, error: err.message },
      { status: 500 }
    );
  }
}
