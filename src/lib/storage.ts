// Image storage for admin uploads and imported product images.
//
// New images go only to the Railway Storage Bucket (S3-compatible, private) and
// are served through /api/media/<key> — see
// src/app/api/media/[...path]/route.ts. Existing Cloudinary URLs are left
// untouched and keep working, but nothing new is uploaded there. Without the
// bucket variables uploads fail with an error.
// Server-only: import from route handlers, never from client components.
import { randomUUID } from "crypto";
import { GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";

// Railway injects these when the bucket is referenced from the service.
const BUCKET = process.env.BUCKET;
const bucketConfigured = Boolean(
  BUCKET && process.env.ENDPOINT && process.env.ACCESS_KEY_ID && process.env.SECRET_ACCESS_KEY
);

export const MEDIA_PATH = "/api/media/";
const UPLOAD_PREFIX = "uploads/";
const MAX_DIMENSION = 2000;
const MAX_REMOTE_BYTES = 15 * 1024 * 1024;

export function storageDriver(): "bucket" | "none" {
  return bucketConfigured ? "bucket" : "none";
}

let s3: S3Client | null = null;
export function getS3(): S3Client {
  if (!bucketConfigured) throw new Error("Storage bucket is not configured (BUCKET / ENDPOINT / ACCESS_KEY_ID / SECRET_ACCESS_KEY)");
  if (!s3) {
    s3 = new S3Client({
      endpoint: process.env.ENDPOINT,
      region: process.env.REGION || "auto",
      credentials: {
        accessKeyId: process.env.ACCESS_KEY_ID as string,
        secretAccessKey: process.env.SECRET_ACCESS_KEY as string,
      },
      // Buckets created before Railway switched to virtual-hosted URLs need path style
      // (the bucket's Credentials tab says which). Set S3_FORCE_PATH_STYLE=true for those.
      forcePathStyle: process.env.S3_FORCE_PATH_STYLE === "true",
    });
  }
  return s3;
}

export function getBucketName(): string {
  return BUCKET as string;
}

/** Absolute site origin for stored URLs (emails and the Meta/Google feeds need absolute links). */
function siteOrigin(fallbackOrigin?: string): string {
  const fromEnv = process.env.NEXT_PUBLIC_SITE_URL || process.env.NEXT_PUBLIC_BASE_URL;
  const origin = fromEnv || fallbackOrigin || (process.env.RAILWAY_PUBLIC_DOMAIN ? `https://${process.env.RAILWAY_PUBLIC_DOMAIN}` : "");
  return origin.replace(/\/+$/, "");
}

/** True for images already in our bucket or on Cloudinary — never re-upload those. */
export function isStoredImageUrl(url: string): boolean {
  return url.includes(MEDIA_PATH + UPLOAD_PREFIX) || url.includes("res.cloudinary.com");
}

function safeFolder(folder: string | undefined): string {
  const cleaned = (folder || "ecommerce")
    .toLowerCase()
    .split("/")
    .map((part) => part.replace(/[^a-z0-9_-]/g, ""))
    .filter(Boolean)
    .slice(0, 3)
    .join("/");
  return cleaned || "ecommerce";
}

const EXT_BY_TYPE: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/avif": "avif",
};

/** Auto-rotate, cap at 2000px and convert to WebP. GIFs (may be animated) are kept as-is. */
async function optimize(buffer: Buffer, contentType: string): Promise<{ body: Buffer; contentType: string; ext: string }> {
  if (contentType !== "image/gif") {
    try {
      const sharp = (await import("sharp")).default;
      const body = await sharp(buffer, { failOn: "none" })
        .rotate()
        .resize({ width: MAX_DIMENSION, height: MAX_DIMENSION, fit: "inside", withoutEnlargement: true })
        .webp({ quality: 85 })
        .toBuffer();
      return { body, contentType: "image/webp", ext: "webp" };
    } catch (error) {
      console.error("[storage] image optimisation failed, storing original:", (error as Error).message);
    }
  }
  return { body: buffer, contentType, ext: EXT_BY_TYPE[contentType] || "bin" };
}

/**
 * Stores an image and returns its public URL.
 * Bucket: https://<site>/api/media/uploads/<folder>/<yyyy>/<mm>/<uuid>.webp
 */
export async function storeImage(
  buffer: Buffer,
  opts: { contentType: string; folder?: string; origin?: string }
): Promise<string> {
  const { body, contentType, ext } = await optimize(buffer, opts.contentType);
  const now = new Date();
  const key = `${UPLOAD_PREFIX}${safeFolder(opts.folder)}/${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, "0")}/${randomUUID()}.${ext}`;
  await getS3().send(
    new PutObjectCommand({
      Bucket: getBucketName(),
      Key: key,
      Body: body,
      ContentType: contentType,
      CacheControl: "public, max-age=31536000, immutable",
    })
  );
  return `${siteOrigin(opts.origin)}${MEDIA_PATH}${key}`;
}

// Blocks fetching internal addresses when importing an image from a pasted URL.
function isPrivateHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  return (
    h === "localhost" ||
    h.endsWith(".internal") ||
    h.endsWith(".local") ||
    /^(127\.|10\.|0\.|169\.254\.|192\.168\.)/.test(h) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(h) ||
    h === "[::1]" ||
    h.startsWith("[fc") ||
    h.startsWith("[fd")
  );
}

async function importImage(url: string): Promise<string> {
  if (!url || typeof url !== "string") return url;
  if (isStoredImageUrl(url) || storageDriver() === "none") return url;

  try {
    let buffer: Buffer;
    let contentType: string;
    const dataUri = url.match(/^data:(image\/[a-z+.-]+);base64,(.+)$/i);
    if (dataUri) {
      contentType = dataUri[1].toLowerCase();
      buffer = Buffer.from(dataUri[2], "base64");
    } else {
      const parsed = new URL(url);
      if (!/^https?:$/.test(parsed.protocol) || isPrivateHost(parsed.hostname)) return url;
      const res = await fetch(parsed, { signal: AbortSignal.timeout(20_000), redirect: "follow" });
      contentType = (res.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
      if (!res.ok || !contentType.startsWith("image/")) return url;
      const declared = Number(res.headers.get("content-length") || 0);
      if (declared > MAX_REMOTE_BYTES) return url;
      buffer = Buffer.from(await res.arrayBuffer());
    }
    if (buffer.length === 0 || buffer.length > MAX_REMOTE_BYTES) return url;
    return await storeImage(buffer, { contentType, folder: "ecommerce/products" });
  } catch (e) {
    console.error("[storage] import failed for", url.slice(0, 120), (e as Error).message);
    return url;
  }
}

/**
 * Copies an image from another site (or a data: URI) into the bucket.
 * Images already in the bucket or on Cloudinary are returned unchanged. If a
 * web link can't be copied, the original link is returned so the save still
 * works. A data: URI that can't be stored throws, so image bytes never end up
 * in MongoDB.
 */
export async function uploadFromUrl(url: string): Promise<string> {
  const stored = await importImage(url);
  if (typeof stored === "string" && /^data:/i.test(stored)) {
    throw new Error("Could not save the pasted image to Railway storage. Upload it as a file instead.");
  }
  return stored;
}

export async function uploadFromUrls(urls: string[]): Promise<string[]> {
  return Promise.all(urls.map((u) => uploadFromUrl(u).catch(() => u)));
}

/** Reads an object from the bucket; null when it doesn't exist. */
export async function readObject(key: string) {
  try {
    return await getS3().send(new GetObjectCommand({ Bucket: getBucketName(), Key: key }));
  } catch (error: any) {
    if (error?.name === "NoSuchKey" || error?.$metadata?.httpStatusCode === 404) return null;
    throw error;
  }
}

export async function writeObject(key: string, body: Buffer, contentType: string) {
  await getS3().send(
    new PutObjectCommand({
      Bucket: getBucketName(),
      Key: key,
      Body: body,
      ContentType: contentType,
      CacheControl: "public, max-age=31536000, immutable",
    })
  );
}
