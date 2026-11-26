// `npm start` — production server (Railway runs this after `npm run build`).
// Uses the standalone server from `output: 'standalone'`, which is much lighter
// than `next start`. Railway sets PORT; we bind to 0.0.0.0 so the proxy can
// reach the app (containers often set HOSTNAME to the container id).
import { existsSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const root = process.cwd();
const server = join(root, ".next", "standalone", "server.js");

// Local `npm start`: load .env like `next start` would. On Railway the
// variables are already in the environment and there is no .env file.
for (const file of [".env.production.local", ".env.local", ".env.production", ".env"]) {
  const path = join(root, file);
  if (existsSync(path)) {
    try {
      process.loadEnvFile(path);
    } catch {
      /* ignore unreadable env files */
    }
  }
}

process.env.HOSTNAME = process.env.HOST || "0.0.0.0";
process.env.PORT = process.env.PORT || "3000";
process.env.NODE_ENV = "production";

if (!existsSync(server)) {
  console.error("[start] .next/standalone/server.js not found - run `npm run build` first.");
  process.exit(1);
}

process.chdir(join(root, ".next", "standalone"));
await import(pathToFileURL(server).href);
