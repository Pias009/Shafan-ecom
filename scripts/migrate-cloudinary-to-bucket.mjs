#!/usr/bin/env node
// Moves every Cloudinary image referenced anywhere in MongoDB to the Railway Storage Bucket.
//
//   node scripts/migrate-cloudinary-to-bucket.mjs <command> [--dir=cloudinary-migration] [--apply]
//
// Commands (run them in this order; only `rewrite --apply` and `rollback --apply` change the database):
//   scan      read-only. Finds every res.cloudinary.com link in every collection (any field, nested
//             JSON, rich text) and writes <dir>/urls.json plus a summary.
//   copy      downloads each image from Cloudinary and uploads it, unchanged, to the bucket under
//             uploads/migrated/<2hex>/<sha1>.<ext>. Resumable (skips objects already there).
//             Writes <dir>/map.json. Does not touch MongoDB.
//   rewrite   replaces each copied Cloudinary link with its /api/media/ link. Without --apply it
//             only reports. With --apply it first saves every old value to <dir>/backup.jsonl, and
//             each document is updated only if it still holds the value that was read (so edits made
//             while it runs are never overwritten).
//   verify    re-scans MongoDB for remaining Cloudinary links and checks each used object exists in
//             the bucket. With --http=https://your-site also requests every new link from the site.
//   rollback  puts the old values from backup.jsonl back (needs --apply).
//
// Cloudinary itself is never modified or deleted, so the old links keep working as a fallback.
//
// Env: DATABASE_URL, BUCKET, ENDPOINT, ACCESS_KEY_ID, SECRET_ACCESS_KEY, REGION (optional),
//      S3_FORCE_PATH_STYLE (optional), NEXT_PUBLIC_SITE_URL (origin used in the new links).
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import mongodb from "mongodb";
import { S3Client, PutObjectCommand, HeadObjectCommand } from "@aws-sdk/client-s3";

const { MongoClient, BSON } = mongodb;
const EJSON = BSON.EJSON;

const [command = "", ...rest] = process.argv.slice(2);
const flags = Object.fromEntries(
  rest.filter((a) => a.startsWith("--")).map((a) => {
    const [k, v] = a.slice(2).split("=");
    return [k, v === undefined ? true : v];
  })
);
const DIR = path.resolve(String(flags.dir || "cloudinary-migration"));
const APPLY = flags.apply === true;
const SKIP = new Set(String(flags.skip || "").split(",").filter(Boolean)); // e.g. --skip=AuditLog,TrackingLog (history only)
const URL_RE = /(?:https?:)?\/\/res\.cloudinary\.com\/[^\s"'<>()\\]+/g;
const MAX_BYTES = 30 * 1024 * 1024;
const KEEP_EXT = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif", "image/avif": "avif" };

const need = (name) => {
  const v = process.env[name];
  if (!v) throw new Error(`Missing env ${name}`);
  return v;
};
const log = (...a) => console.log(...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const readJson = (f, fallback) => (fs.existsSync(path.join(DIR, f)) ? JSON.parse(fs.readFileSync(path.join(DIR, f), "utf8")) : fallback);
const writeJson = (f, data) => {
  fs.mkdirSync(DIR, { recursive: true });
  fs.writeFileSync(path.join(DIR, f), JSON.stringify(data, null, 2));
};

async function pool(items, size, fn) {
  let i = 0;
  const workers = Array.from({ length: Math.min(size, items.length) }, async () => {
    while (i < items.length) {
      const idx = i++;
      await fn(items[idx], idx);
    }
  });
  await Promise.all(workers);
}

// ---------- URL helpers ----------
function cleanUrl(raw) {
  let u = raw.replace(/[.,;:!]+$/, "");
  if (u.startsWith("//")) u = "https:" + u;
  return u.replace(/^http:/, "https:");
}
/** The address we download: the link as stored, without query or hash. */
function sourceOf(raw) {
  return cleanUrl(raw).split(/[?#]/)[0];
}
function keyFor(source) {
  const h = createHash("sha1").update(source).digest("hex");
  return { h, base: `uploads/migrated/${h.slice(0, 2)}/${h}` };
}
function isImageUpload(source) {
  return /^https:\/\/res\.cloudinary\.com\/[^/]+\/image\/upload\//.test(source);
}

// ---------- document walking ----------
const isPlain = (v) => v !== null && typeof v === "object" && Object.getPrototypeOf(v) === Object.prototype;

/** Returns the same value when nothing changed, otherwise a copy with strings rewritten. */
function mapStrings(value, fn) {
  if (typeof value === "string") return fn(value);
  if (Array.isArray(value)) {
    let changed = false;
    const out = value.map((v) => {
      const n = mapStrings(v, fn);
      if (n !== v) changed = true;
      return n;
    });
    return changed ? out : value;
  }
  if (isPlain(value)) {
    let changed = false;
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      const n = mapStrings(v, fn);
      if (n !== v) changed = true;
      out[k] = n;
    }
    return changed ? out : value;
  }
  return value;
}

async function connect() {
  const client = new MongoClient(need("DATABASE_URL"));
  await client.connect();
  return { client, db: client.db() };
}

/** Calls onField(collectionName, doc, field, value) for each top-level field holding a Cloudinary mention. */
async function eachCloudinaryField(db, onField) {
  const collections = (await db.listCollections({}, { nameOnly: true }).toArray())
    .map((c) => c.name)
    .filter((n) => !n.startsWith("system.") && !SKIP.has(n))
    .sort();
  const stats = {};
  for (const name of collections) {
    let docs = 0;
    let hits = 0;
    const cursor = db.collection(name).find({}, { batchSize: 200 });
    for await (const doc of cursor) {
      docs++;
      for (const [field, value] of Object.entries(doc)) {
        if (field === "_id") continue;
        let found = false;
        mapStrings(value, (s) => {
          if (s.includes("res.cloudinary.com")) found = true;
          return s;
        });
        if (found) {
          hits++;
          await onField(name, doc, field, value);
        }
      }
    }
    stats[name] = { docs, fieldsWithCloudinary: hits };
  }
  return stats;
}

// ---------- commands ----------
async function scan() {
  const { client, db } = await connect();
  const urls = {};
  const clouds = {};
  let mentions = 0;
  let unmatched = 0;
  const stats = await eachCloudinaryField(db, (collection, doc, field, value) => {
    mapStrings(value, (s) => {
      const found = s.match(URL_RE) || [];
      const total = (s.match(/res\.cloudinary\.com/g) || []).length;
      mentions += total;
      unmatched += Math.max(0, total - found.length);
      for (const raw of found) {
        const source = sourceOf(raw);
        const entry = (urls[source] ||= { count: 0, supported: isImageUpload(source), where: {} });
        entry.count++;
        entry.where[`${collection}.${field}`] = (entry.where[`${collection}.${field}`] || 0) + 1;
        const cloud = source.split("/")[3];
        clouds[cloud] = (clouds[cloud] || 0) + 1;
      }
      return s;
    });
  });
  await client.close();
  writeJson("urls.json", urls);
  const list = Object.entries(urls);
  const unsupported = list.filter(([, v]) => !v.supported);
  const transformed = list.filter(([u]) => /\/upload\/[a-z]{1,3}_[^/]*\//.test(u));
  log("\nCollections with Cloudinary links:");
  for (const [name, s] of Object.entries(stats)) if (s.fieldsWithCloudinary) log(`  ${name}: ${s.fieldsWithCloudinary} field(s) in ${s.docs} doc(s)`);
  log(`\nTotal mentions: ${mentions}  unique image links: ${list.length}  cloud names: ${JSON.stringify(clouds)}`);
  log(`Links carrying transformations (kept exactly as stored): ${transformed.length}`);
  log(`Not plain /image/upload/ links (will be left unchanged): ${unsupported.length}`);
  unsupported.slice(0, 10).forEach(([u]) => log("   ", u));
  if (unmatched) log(`WARNING: ${unmatched} mention(s) did not match the link pattern (escaped or odd formats) and will be left unchanged.`);
  log(`\nWrote ${path.join(DIR, "urls.json")}`);
}

function makeS3() {
  return new S3Client({
    endpoint: need("ENDPOINT"),
    region: process.env.REGION || "auto",
    credentials: { accessKeyId: need("ACCESS_KEY_ID"), secretAccessKey: need("SECRET_ACCESS_KEY") },
    forcePathStyle: process.env.S3_FORCE_PATH_STYLE === "true",
  });
}

async function head(s3, key) {
  try {
    const r = await s3.send(new HeadObjectCommand({ Bucket: need("BUCKET"), Key: key }));
    return { size: r.ContentLength ?? 0, type: r.ContentType || "" };
  } catch (e) {
    if (e?.name === "NotFound" || e?.$metadata?.httpStatusCode === 404) return null;
    throw e;
  }
}

async function download(source) {
  let lastError;
  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      const res = await fetch(source, { signal: AbortSignal.timeout(30_000), redirect: "follow" });
      if (res.status === 404 || res.status === 410) throw Object.assign(new Error(`HTTP ${res.status}`), { permanent: true });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const type = (res.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
      if (!type.startsWith("image/")) throw Object.assign(new Error(`not an image (${type || "no content-type"})`), { permanent: true });
      const body = Buffer.from(await res.arrayBuffer());
      if (!body.length) throw new Error("empty body");
      if (body.length > MAX_BYTES) throw Object.assign(new Error("larger than 30MB"), { permanent: true });
      return { body, type };
    } catch (e) {
      lastError = e;
      if (e.permanent) break;
      await sleep(500 * attempt * attempt);
    }
  }
  throw lastError;
}

async function copy() {
  const urls = readJson("urls.json", null);
  if (!urls) throw new Error("Run `scan` first (no urls.json).");
  const origin = need("NEXT_PUBLIC_SITE_URL").replace(/\/+$/, "");
  const s3 = makeS3();
  const map = readJson("map.json", {});
  const failed = {};
  const todo = Object.entries(urls).filter(([, v]) => v.supported).map(([u]) => u);
  let done = 0;
  let uploaded = 0;
  let reused = 0;
  await pool(todo, 6, async (source) => {
    const { h, base } = keyFor(source);
    try {
      // Reuse an object from an earlier run (any extension we could have produced).
      let existing = null;
      for (const ext of ["webp", "jpg", "png", "gif", "avif"]) {
        const found = await head(s3, `${base}.${ext}`);
        if (found && found.size > 0) {
          existing = { key: `${base}.${ext}`, ...found };
          break;
        }
      }
      if (existing) {
        map[source] = { key: existing.key, newUrl: `${origin}/api/media/${existing.key}`, bytes: existing.size, type: existing.type };
        reused++;
      } else {
        const { body: raw, type: rawType } = await download(source);
        let body = raw;
        let type = rawType;
        let ext = KEEP_EXT[type];
        if (!ext) {
          const sharp = (await import("sharp")).default; // svg, tiff, bmp… → WebP
          body = await sharp(raw, { failOn: "none" }).webp({ quality: 90 }).toBuffer();
          type = "image/webp";
          ext = "webp";
        }
        const key = `${base}.${ext}`;
        await s3.send(
          new PutObjectCommand({ Bucket: need("BUCKET"), Key: key, Body: body, ContentType: type, CacheControl: "public, max-age=31536000, immutable" })
        );
        const check = await head(s3, key);
        if (!check || check.size !== body.length) throw new Error("uploaded object failed the size check");
        map[source] = { key, newUrl: `${origin}/api/media/${key}`, bytes: body.length, type };
        uploaded++;
      }
    } catch (e) {
      failed[source] = e.message || String(e);
    }
    done++;
    if (done % 25 === 0 || done === todo.length) {
      log(`  ${done}/${todo.length}  uploaded ${uploaded}  reused ${reused}  failed ${Object.keys(failed).length}`);
      writeJson("map.json", map);
    }
  });
  writeJson("map.json", map);
  writeJson("failed.json", failed);
  log(`\nCopied ${uploaded}, reused ${reused}, failed ${Object.keys(failed).length}. Wrote map.json${Object.keys(failed).length ? " and failed.json (those links stay on Cloudinary)" : ""}.`);
}

function rewriter(map) {
  const unresolved = new Set();
  const fn = (s) => {
    if (!s.includes("res.cloudinary.com")) return s;
    return s.replace(URL_RE, (raw) => {
      const hit = map[sourceOf(raw)];
      if (!hit) {
        unresolved.add(raw);
        return raw;
      }
      // keep any query/hash that followed the link out of the replacement (we only replaced the link itself)
      return hit.newUrl;
    });
  };
  return { fn, unresolved };
}

async function rewrite() {
  const map = readJson("map.json", null);
  if (!map) throw new Error("Run `copy` first (no map.json).");
  const s3 = makeS3();
  const { client, db } = await connect();
  const { fn, unresolved } = rewriter(map);
  const plan = []; // { collection, _id, fields: {name: {old, next}} }
  const stats = await eachCloudinaryField(db, (collection, doc, field, value) => {
    const next = mapStrings(value, fn);
    if (next === value) return;
    let entry = plan.find((p) => p.collection === collection && String(p._id) === String(doc._id));
    if (!entry) plan.push((entry = { collection, _id: doc._id, fields: {} }));
    entry.fields[field] = { old: value, next };
  });
  const perCollection = {};
  for (const p of plan) perCollection[p.collection] = (perCollection[p.collection] || 0) + 1;
  log("\nDocuments to update:", JSON.stringify(perCollection));
  log(`Total documents: ${plan.length}. Links left unchanged (not copied / unsupported): ${unresolved.size}`);

  // Pre-flight: every object we are about to point at must exist in the bucket.
  const keys = new Set(Object.values(map).map((m) => m.key));
  const missing = [];
  await pool([...keys], 8, async (key) => {
    if (!(await head(s3, key))) missing.push(key);
  });
  if (missing.length) {
    await client.close();
    throw new Error(`${missing.length} copied object(s) are missing from the bucket (e.g. ${missing[0]}). Run \`copy\` again. Nothing was changed.`);
  }
  log(`Bucket check passed for ${keys.size} object(s).`);

  if (!APPLY) {
    log("\nDry run — nothing written. Re-run with --apply to update MongoDB (a backup is saved first).");
    await client.close();
    return;
  }

  fs.mkdirSync(DIR, { recursive: true });
  const backupFile = path.join(DIR, "backup.jsonl");
  const fd = fs.openSync(backupFile, "a");
  let updated = 0;
  let conflicts = 0;
  for (const p of plan) {
    for (const [field, v] of Object.entries(p.fields)) {
      fs.writeSync(fd, EJSON.stringify({ c: p.collection, id: p._id, f: field, old: v.old }, { relaxed: false }) + "\n");
    }
  }
  fs.fsyncSync(fd);
  fs.closeSync(fd);
  log(`Backup written: ${backupFile}`);
  for (const p of plan) {
    const filter = { _id: p._id };
    const set = {};
    for (const [field, v] of Object.entries(p.fields)) {
      filter[field] = v.old; // only update if unchanged since we read it
      set[field] = v.next;
    }
    const res = await db.collection(p.collection).updateOne(filter, { $set: set });
    if (res.modifiedCount === 1) updated++;
    else {
      conflicts++;
      log(`  skipped ${p.collection} ${p._id} (changed while running — re-run rewrite to pick it up)`);
    }
  }
  await client.close();
  log(`\nUpdated ${updated} document(s). Skipped ${conflicts}.`);
}

async function verify() {
  const map = readJson("map.json", {});
  const s3 = makeS3();
  const { client, db } = await connect();
  const remaining = {};
  await eachCloudinaryField(db, (collection, doc, field, value) => {
    mapStrings(value, (s) => {
      for (const raw of s.match(URL_RE) || []) remaining[sourceOf(raw)] = (remaining[sourceOf(raw)] || 0) + 1;
      return s;
    });
  });
  // Every new link that MongoDB now holds
  const origin = need("NEXT_PUBLIC_SITE_URL").replace(/\/+$/, "");
  const newLinks = new Set();
  const collections = (await db.listCollections({}, { nameOnly: true }).toArray()).map((c) => c.name).filter((n) => !n.startsWith("system.") && !SKIP.has(n));
  for (const name of collections) {
    for await (const doc of db.collection(name).find({})) {
      for (const [field, value] of Object.entries(doc)) {
        if (field === "_id") continue;
        mapStrings(value, (s) => {
          for (const m of s.match(/\/api\/media\/uploads\/migrated\/[a-z0-9/]+\.[a-z0-9]+/g) || []) newLinks.add(m);
          return s;
        });
      }
    }
  }
  await client.close();
  log(`\nCloudinary links still in MongoDB: ${Object.keys(remaining).length} unique`);
  Object.keys(remaining).slice(0, 15).forEach((u) => log("   ", u));
  const known = new Set(Object.values(map).map((m) => "/api/media/" + m.key));
  const unknown = [...newLinks].filter((l) => !known.has(l));
  log(`Migrated links in MongoDB: ${newLinks.size}${unknown.length ? ` (${unknown.length} not in map.json)` : ""}`);
  const missing = [];
  await pool([...newLinks], 8, async (link) => {
    if (!(await head(s3, link.replace("/api/media/", "")))) missing.push(link);
  });
  log(`Missing from bucket: ${missing.length}`);
  missing.slice(0, 10).forEach((m) => log("   ", m));
  if (flags.http) {
    const site = String(flags.http === true ? origin : flags.http).replace(/\/+$/, "");
    const bad = [];
    await pool([...newLinks], 6, async (link) => {
      try {
        const res = await fetch(site + link, { signal: AbortSignal.timeout(30_000) });
        const type = res.headers.get("content-type") || "";
        const body = await res.arrayBuffer();
        if (!res.ok || !type.startsWith("image/") || !body.byteLength) bad.push(`${link} -> ${res.status} ${type}`);
      } catch (e) {
        bad.push(`${link} -> ${e.message}`);
      }
    });
    log(`Requested from ${site}: ${newLinks.size - bad.length}/${newLinks.size} served OK`);
    bad.slice(0, 15).forEach((b) => log("   ", b));
  }
}

async function rollback() {
  const file = path.join(DIR, "backup.jsonl");
  if (!fs.existsSync(file)) throw new Error(`No backup at ${file}`);
  const rows = fs.readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => EJSON.parse(l, { relaxed: false }));
  log(`${rows.length} saved value(s) to restore.`);
  if (!APPLY) return log("Dry run. Re-run with --apply to restore them.");
  const { client, db } = await connect();
  let restored = 0;
  const seen = new Set(); // if rewrite ran more than once, the oldest saved value of a field is the original
  for (const r of rows) {
    const id = `${r.c}/${r.id}/${r.f}`;
    if (seen.has(id)) continue;
    seen.add(id);
    const res = await db.collection(r.c).updateOne({ _id: r.id }, { $set: { [r.f]: r.old } });
    if (res.matchedCount) restored++;
  }
  await client.close();
  log(`Restored ${restored} field(s).`);
}

const commands = { scan, copy, rewrite, verify, rollback };
if (!commands[command]) {
  console.error("Usage: node scripts/migrate-cloudinary-to-bucket.mjs <scan|copy|rewrite|verify|rollback> [--dir=...] [--apply] [--skip=A,B] [--http=https://site]");
  process.exit(1);
}
commands[command]().catch((e) => {
  console.error("\nFAILED:", e.message);
  process.exit(1);
});
