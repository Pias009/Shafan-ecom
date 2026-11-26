import { NextRequest, NextResponse } from "next/server";
import { readObject, storageDriver, writeObject } from "@/lib/storage";

// GET /api/media/uploads/<...>.webp[?w=640]
// Railway Storage Buckets are private, so images are served through this route.
// ?w= returns a resized WebP (Cloudinary-style); each size is generated once and
// saved back to the bucket under variants/, so later requests are a plain read.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const WIDTHS = [64, 128, 256, 384, 640, 828, 1080, 1600];
const KEY_RE = /^uploads\/[a-z0-9_\-/]+\.(webp|jpg|jpeg|png|gif|avif)$/i;
const CACHE = "public, max-age=31536000, immutable";

type Params = { params: Promise<{ path: string[] }> };

function snapWidth(raw: string | null): number | null {
  const w = Number(raw);
  if (!raw || !Number.isFinite(w) || w <= 0) return null;
  return WIDTHS.find((allowed) => allowed >= w) ?? WIDTHS[WIDTHS.length - 1];
}

async function bodyToBuffer(body: any): Promise<Buffer> {
  return Buffer.from(await body.transformToByteArray());
}

function respond(req: NextRequest, body: BodyInit, contentType: string, etag?: string) {
  if (etag && req.headers.get("if-none-match") === etag) {
    return new NextResponse(null, { status: 304, headers: { ETag: etag, "Cache-Control": CACHE } });
  }
  return new NextResponse(body, {
    headers: {
      "Content-Type": contentType,
      "Cache-Control": CACHE,
      "X-Content-Type-Options": "nosniff",
      ...(etag ? { ETag: etag } : {}),
    },
  });
}

export async function GET(req: NextRequest, { params }: Params) {
  if (storageDriver() !== "bucket") {
    return NextResponse.json({ error: "Media storage is not configured" }, { status: 404 });
  }

  const { path } = await params;
  const key = (path || []).map(decodeURIComponent).join("/");
  if (!KEY_RE.test(key) || key.includes("..")) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  try {
    const width = snapWidth(req.nextUrl.searchParams.get("w"));
    const isGif = key.toLowerCase().endsWith(".gif");

    if (width && !isGif) {
      const variantKey = `variants/w${width}/${key.replace(/\.[a-z0-9]+$/i, "")}.webp`;
      const cached = await readObject(variantKey);
      if (cached?.Body) {
        return respond(req, cached.Body.transformToWebStream() as ReadableStream, "image/webp", cached.ETag);
      }

      const original = await readObject(key);
      if (!original?.Body) return NextResponse.json({ error: "Not found" }, { status: 404 });
      const sharp = (await import("sharp")).default;
      const resized = await sharp(await bodyToBuffer(original.Body), { failOn: "none" })
        .rotate()
        .resize({ width, withoutEnlargement: true })
        .webp({ quality: 80 })
        .toBuffer();
      // Save the size for next time; serving shouldn't wait on (or fail because of) the write.
      writeObject(variantKey, resized, "image/webp").catch((e) =>
        console.error("[media] variant save failed:", variantKey, e?.message)
      );
      return respond(req, new Uint8Array(resized), "image/webp");
    }

    const object = await readObject(key);
    if (!object?.Body) return NextResponse.json({ error: "Not found" }, { status: 404 });
    return respond(
      req,
      object.Body.transformToWebStream() as ReadableStream,
      object.ContentType || "application/octet-stream",
      object.ETag
    );
  } catch (error: any) {
    console.error("[media] read failed:", key, error?.message);
    return NextResponse.json({ error: "Failed to load image" }, { status: 500 });
  }
}
