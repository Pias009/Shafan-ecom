import { NextResponse } from "next/server";
import { getMaintenance } from "@/lib/maintenance";

export const dynamic = "force-dynamic";

// Public: the countdown bar reads this. `now` lets it ignore a wrong clock on the visitor's device.
export async function GET() {
  const now = Date.now();
  return NextResponse.json({ ...getMaintenance(now), now });
}
