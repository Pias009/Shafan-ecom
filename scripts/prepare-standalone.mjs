// Runs after `next build` (npm "postbuild"). With output: 'standalone', Next
// writes a self-contained server to .next/standalone but leaves out the static
// assets; copy them in so `npm start` (scripts/start.mjs) serves CSS, JS and
// /public files. Harmless where the standalone folder isn't used (Vercel).
import { cpSync, existsSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();
const standalone = join(root, ".next", "standalone");

if (!existsSync(standalone)) {
  console.log("[prepare-standalone] no .next/standalone folder, skipping");
  process.exit(0);
}

const copies = [
  [join(root, "public"), join(standalone, "public")],
  [join(root, ".next", "static"), join(standalone, ".next", "static")],
];

for (const [from, to] of copies) {
  if (!existsSync(from)) continue;
  cpSync(from, to, { recursive: true, force: true });
  console.log(`[prepare-standalone] copied ${from.replace(root + "/", "")} -> ${to.replace(root + "/", "")}`);
}
