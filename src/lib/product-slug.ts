import { randomUUID } from 'crypto';
import { prisma } from '@/lib/prisma';

function slugify(text: string): string {
  return text
    .toLowerCase()
    .trim()
    .replace(/[^\w\s-]/g, '') // Remove special characters
    .replace(/\s+/g, '-') // Replace spaces with hyphens
    .replace(/-+/g, '-') // Replace multiple hyphens with single hyphen
    .replace(/^-|-$/g, '')
    .substring(0, 100); // Limit length
}

/**
 * A slug no other product uses (Product.slug is unique). Names with no Latin
 * letters (e.g. Arabic) slugify to nothing, so they get a random one.
 */
export async function uniqueProductSlug(source: string): Promise<string> {
  const base = slugify(source) || `product-${randomUUID().slice(0, 8)}`;
  let slug = base;
  for (let n = 2; await prisma.product.findFirst({ where: { slug }, select: { id: true } }); n++) {
    slug = `${base}-${n}`;
  }
  return slug;
}
