import { NextRequest, NextResponse } from 'next/server';
import geoip from 'geoip-country';

// Visitor country for prices, currency and the locked checkout country
// (called once per visit by GlobalInitializer).
// Order: test param -> edge geo header (Vercel / Cloudflare, when present)
// -> offline IP lookup (Railway sends no geo header) -> AE.
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function clientIp(req: NextRequest): string | null {
  // Railway's proxy (and most others) put the original client first in X-Forwarded-For.
  const forwarded = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  const ip = forwarded || req.headers.get('x-real-ip')?.trim() || null;
  return ip ? ip.replace(/^::ffff:/, '') : null;
}

export async function GET(req: NextRequest) {
  // Allow testing via query parameter: /api/geo?test_country=AE
  const testCountry = req.nextUrl.searchParams.get('test_country');
  if (testCountry) {
    return NextResponse.json({ country: testCountry.toUpperCase() });
  }

  const fromHeader =
    req.headers.get('x-vercel-ip-country') ||
    req.headers.get('cf-ipcountry') ||
    req.headers.get('x-country-code');
  if (fromHeader && fromHeader !== 'XX') {
    return NextResponse.json({ country: fromHeader.toUpperCase(), source: 'edge' });
  }

  const ip = clientIp(req);
  const looked = ip ? geoip.lookup(ip) : null;
  if (looked?.country) {
    return NextResponse.json({ country: looked.country.toUpperCase(), source: 'ip' });
  }

  return NextResponse.json({ country: 'AE', source: 'default' });
}
