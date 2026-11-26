import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

// Railway health check (and uptime monitors): must hit the database live, never a cached response.
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const count = await prisma.product.count();
    const users = await prisma.user.count();
    
    return NextResponse.json({
      status: "ok",
      database: "connected",
      products: count,
      users: users,
      timestamp: new Date().toISOString()
    });
  } catch (error: any) {
    console.error("Health check error:", error.message);
    console.error("Error code:", error.code);
    
    return NextResponse.json({
      status: "error",
      database: "disconnected",
      error: error.message,
      code: error.code,
      timestamp: new Date().toISOString()
    }, { status: 500 });
  }
}
