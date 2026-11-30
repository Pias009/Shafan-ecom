/** Uploads one product image to Railway storage and returns its URL; throws with the server's reason. */
export async function uploadProductImage(file: File): Promise<string> {
  const fd = new FormData();
  fd.append('file', file);
  fd.append('folder', 'ecommerce/products');
  const res = await fetch('/api/admin/upload', { method: 'POST', body: fd });
  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.url) throw new Error(data?.error || `Upload failed (${res.status})`);
  return data.url;
}

/** Uploads several images; one bad file doesn't lose the others. */
export async function uploadProductImages(files: File[]): Promise<{ urls: string[]; errors: string[] }> {
  const results = await Promise.allSettled(files.map(uploadProductImage));
  return {
    urls: results.flatMap((r) => (r.status === 'fulfilled' ? [r.value] : [])),
    errors: results.flatMap((r, i) => (r.status === 'rejected' ? [`${files[i].name}: ${r.reason?.message}`] : [])),
  };
}
