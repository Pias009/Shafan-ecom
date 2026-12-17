// Aramex Shipping API (JSON/REST), used by checkout to book a courier for each
// delivered order. Request shapes follow Aramex's ShippingAPI.V2 contracts:
// ClientInfo + Transaction + LabelInfo + Shipments[{ Shipper, Consignee,
// Details }], with WCF dates ("/Date(ms)/").
//
// ARAMEX_USE_DEV=true sends everything to Aramex's test server
// (ws.dev.aramex.net): no real pickups are booked. Leave it unset on the live site.

const ARAMEX_USE_DEV = process.env.ARAMEX_USE_DEV === 'true';
const ARAMEX_HOST = ARAMEX_USE_DEV ? 'https://ws.dev.aramex.net' : 'https://ws.aramex.net';
// The bare `.svc` URL is the SOAP service, which rejects JSON ("content type
// 'application/json' was not the expected type 'text/xml'"); JSON lives under /json.
const ARAMEX_SHIPPING_URL = `${ARAMEX_HOST}/ShippingAPI.V2/Shipping/Service_1_0.svc/json`;
const ARAMEX_TRACKING_URL = `${ARAMEX_HOST}/ShippingAPI.V2/Tracking/Service_1_0.svc/json`;

const env = (...names: string[]) => names.map((n) => process.env[n]).find((v) => v && v.trim())?.trim() || '';

function clientInfo() {
  return {
    UserName: env('ARAMEX_USER_NAME', 'ARAMEX_USER'),
    Password: env('ARAMEX_PASSWORD'),
    Version: 'v1.0',
    AccountNumber: env('ARAMEX_ACCOUNT_NUMBER', 'ARAMEX_ACCOUNTNO'),
    AccountPin: env('ARAMEX_ACCOUNT_PIN', 'ARAMEX_ACCOUNTPIN'),
    AccountEntity: env('ARAMEX_ENTITY') || 'DXB',
    AccountCountryCode: env('ARAMEX_COUNTRYCODE') || 'AE',
    Source: 24,
  };
}

const transaction = (reference = '') => ({
  Reference1: reference, Reference2: '', Reference3: '', Reference4: '', Reference5: '',
});

/** WCF JSON date, the only date format Aramex's JSON endpoints accept. */
const wcfDate = (d: Date) => `/Date(${d.getTime()})/`;

const GCC = ['AE', 'KW', 'SA', 'BH', 'QA', 'OM'] as const;

const CAPITALS: Record<string, string> = {
  AE: 'Dubai',
  KW: 'Kuwait City',
  SA: 'Riyadh',
  BH: 'Manama',
  QA: 'Doha',
  OM: 'Muscat',
};

const CURRENCY: Record<string, string> = { AE: 'AED', KW: 'KWD', SA: 'SAR', BH: 'BHD', QA: 'QAR', OM: 'OMR' };

type Notification = { Code?: string; Message?: string };
type AramexReply = {
  HasErrors?: boolean;
  Notifications?: Notification[];
  Shipments?: { ID?: string; HasErrors?: boolean; Notifications?: Notification[]; ShipmentLabel?: { LabelURL?: string } }[];
};

/** Aramex answers 200 with HasErrors + Notifications (top level or per shipment) when it rejects a request. */
function aramexErrors(result: AramexReply): string | null {
  const failed = [result, ...(result?.Shipments || [])].filter((r) => r?.HasErrors);
  if (!failed.length) return null;
  const notes = failed
    .flatMap((r) => r.Notifications || [])
    .map((n) => [n.Code, n.Message].filter(Boolean).join(': '))
    .filter(Boolean);
  return notes.join('; ') || 'unknown error';
}

async function callAramex(url: string, body: unknown, label: string): Promise<AramexReply> {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
  });
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`${label}: ${response.status} ${response.statusText} ${text.slice(0, 300)}`.trim());
  }
  let result: AramexReply;
  try {
    result = JSON.parse(text);
  } catch {
    throw new Error(`${label}: unexpected reply ${text.slice(0, 300)}`);
  }
  const rejected = aramexErrors(result);
  if (rejected) throw new Error(`${label}: ${rejected}`);
  return result;
}

export interface ShipmentData {
  orderId: string;
  recipientName: string;
  recipientPhone: string;
  recipientEmail: string;
  recipientAddress: string;
  recipientCity: string;
  recipientCountry: string;
  /** Aramex product type override (e.g. ONP, PPX, EPX); defaults by route. */
  productCode?: string;
  weight: number;
  description: string;
  pieces: number;
  /** Cash to collect on delivery (COD orders only). */
  codAmount?: number;
  /** Currency of codAmount; defaults to the destination country's currency. */
  codCurrency?: string;
}

export async function createAramexShipment(data: ShipmentData) {
  const country = (data.recipientCountry || 'AE').toUpperCase();
  const shipperCountry = env('ARAMEX_SHIPPER_COUNTRY', 'ARAMEX_COUNTRYCODE') || 'AE';
  const domestic = country === shipperCountry;
  const city = data.recipientCity && data.recipientCity !== 'City' ? data.recipientCity : CAPITALS[country] || '';
  const cod = data.codAmount && data.codAmount > 0 ? data.codAmount : 0;
  const now = new Date();

  const productType =
    (domestic ? env('ARAMEX_PRODUCT_TYPE_DOM') : env('ARAMEX_PRODUCT_TYPE_EXP')) ||
    (data.productCode && data.productCode !== 'PDS' ? data.productCode : domestic ? 'ONP' : 'EPX');

  const shipperPhone = env('ARAMEX_SHIPPER_PHONE') || '+971048387827';
  const payload = {
    ClientInfo: clientInfo(),
    Transaction: transaction(data.orderId),
    LabelInfo: { ReportID: 9201, ReportType: 'URL' },
    Shipments: [
      {
        Reference1: data.orderId,
        Reference2: '',
        Reference3: '',
        Shipper: {
          Reference1: data.orderId,
          Reference2: '',
          AccountNumber: clientInfo().AccountNumber,
          PartyAddress: {
            Line1: env('ARAMEX_SHIPPER_ADDRESS') || 'Office 405, Al Diyafa Center, Satwa roundabout',
            Line2: '',
            Line3: '',
            City: env('ARAMEX_SHIPPER_CITY') || 'Dubai',
            StateOrProvinceCode: '',
            PostCode: '',
            CountryCode: shipperCountry,
          },
          Contact: {
            Department: '',
            PersonName: env('ARAMEX_SHIPPER_NAME') || 'SHANFA STORE',
            Title: '',
            CompanyName: 'Al Shafa General Trading Co. L.L.C',
            PhoneNumber1: shipperPhone,
            PhoneNumber1Ext: '',
            PhoneNumber2: '',
            PhoneNumber2Ext: '',
            FaxNumber: '',
            CellPhone: shipperPhone,
            EmailAddress: env('ARAMEX_SHIPPER_EMAIL') || 'support@shanfaglobal.com',
            Type: '',
          },
        },
        Consignee: {
          Reference1: '',
          Reference2: '',
          AccountNumber: '',
          PartyAddress: {
            Line1: data.recipientAddress,
            Line2: '',
            Line3: '',
            City: city,
            StateOrProvinceCode: '',
            PostCode: '',
            CountryCode: country,
          },
          Contact: {
            Department: '',
            PersonName: data.recipientName,
            Title: '',
            CompanyName: data.recipientName,
            PhoneNumber1: data.recipientPhone,
            PhoneNumber1Ext: '',
            PhoneNumber2: '',
            PhoneNumber2Ext: '',
            FaxNumber: '',
            CellPhone: data.recipientPhone,
            EmailAddress: data.recipientEmail,
            Type: '',
          },
        },
        ThirdParty: null,
        ShippingDateTime: wcfDate(now),
        DueDate: wcfDate(new Date(now.getTime() + 3 * 24 * 60 * 60 * 1000)),
        Comments: data.description,
        PickupLocation: 'Reception',
        OperationsInstructions: '',
        AccountingInstrcutions: '', // Aramex's own spelling
        Details: {
          Dimensions: null,
          ActualWeight: { Unit: 'KG', Value: Math.max(Number(data.weight) || 0, 0.5) },
          ChargeableWeight: null,
          DescriptionOfGoods: 'Beauty and personal care products',
          GoodsOriginCountry: shipperCountry,
          NumberOfPieces: Math.max(1, Math.round(data.pieces || 1)),
          ProductGroup: domestic ? 'DOM' : 'EXP',
          ProductType: productType,
          PaymentType: 'P', // shipping charged to our account
          PaymentOptions: '',
          CustomsValueAmount: null,
          CashOnDeliveryAmount: cod ? { Value: cod, CurrencyCode: data.codCurrency || CURRENCY[country] || 'AED' } : null,
          InsuranceAmount: null,
          CashAdditionalAmount: null,
          CashAdditionalAmountDescription: '',
          CollectAmount: null,
          Services: cod ? 'CODS' : '',
          Items: [],
        },
        Attachments: [],
        ForeignHAWB: '',
        TransportType: 0,
        PickupGUID: '',
        Number: null,
        ScheduledDelivery: null,
      },
    ],
  };

  try {
    return await callAramex(`${ARAMEX_SHIPPING_URL}/CreateShipments`, payload, 'Aramex API error');
  } catch (error) {
    console.error('Aramex shipment creation failed:', error);
    throw error;
  }
}

export async function trackAramexShipment(trackingNumber: string) {
  const payload = {
    ClientInfo: clientInfo(),
    Transaction: transaction(),
    GetLastTrackingUpdateOnly: false,
    Shipments: [trackingNumber],
  };

  try {
    return await callAramex(`${ARAMEX_TRACKING_URL}/TrackShipments`, payload, 'Aramex tracking error');
  } catch (error) {
    console.error('Aramex tracking failed:', error);
    throw error;
  }
}

/** Countries checkout books Aramex for. */
export function getAramexCountries() {
  return [...GCC];
}

/**
 * Recipient fields for createAramexShipment from an order's shipping address,
 * covering both address shapes checkout has stored (fullName/house_building/
 * street_road/area_name/city_name, and the older first_name/address_1/city).
 */
export function aramexRecipientFromOrder(order: { email?: string | null; shippingAddress?: unknown }) {
  const a = (order.shippingAddress || {}) as Record<string, string | undefined>;
  const name =
    a.fullName ||
    `${a.first_name || a.firstName || ''} ${a.last_name || a.lastName || ''}`.trim() ||
    'Customer';
  const line = [a.house_building || a.address_2, a.street_road || a.address_1 || a.address1, a.area_name || a.area]
    .filter(Boolean)
    .join(', ');
  return {
    recipientName: name,
    recipientPhone: a.phone || '',
    recipientEmail: order.email || a.email || '',
    recipientAddress: line || a.city_name || a.city || '',
    recipientCity: a.city_name || a.city || '',
    recipientCountry: (a.country || 'AE').toUpperCase(),
  };
}
