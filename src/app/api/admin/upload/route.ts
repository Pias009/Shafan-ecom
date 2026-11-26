import { NextRequest, NextResponse } from "next/server";
import { getAdminApiSession } from "@/lib/admin-session";
import { storeImage } from "@/lib/storage";

// New images go to the Railway Storage Bucket (served via /api/media), or to
// Cloudinary when no bucket is configured. See src/lib/storage.ts.
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const session = await getAdminApiSession();
  if (!session) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    const formData = await req.formData();
    const file = formData.get("file") as File | null;
    const folder = (formData.get("folder") as string) || "ecommerce";

    if (!file) {
      return NextResponse.json({ error: "No file provided" }, { status: 400 });
    }

    const validTypes = ["image/jpeg", "image/png", "image/webp", "image/gif", "image/avif"];
    if (!validTypes.includes(file.type)) {
      return NextResponse.json({ error: "Invalid file type" }, { status: 400 });
    }

    if (file.size > 10 * 1024 * 1024) {
      return NextResponse.json({ error: "File too large (max 10MB)" }, { status: 400 });
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const url = await storeImage(buffer, { contentType: file.type, folder, origin: req.nextUrl.origin });

    return NextResponse.json({ url }, { status: 201 });
  } catch (error: any) {
    console.error("Upload error:", error?.message);
    return NextResponse.json({ error: error?.message || "Upload failed" }, { status: 500 });
  }
}
