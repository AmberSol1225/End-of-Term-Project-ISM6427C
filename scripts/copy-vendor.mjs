// Build step: copy the supabase-js UMD bundle to public/vendor/ so it is served
// from our own origin (CSP script-src 'self'). Reads no environment variables.
import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const src = resolve(root, "node_modules/@supabase/supabase-js/dist/umd/supabase.js");
const destDir = resolve(root, "public/vendor");
const dest = resolve(destDir, "supabase.js");

if (!existsSync(src)) {
  console.error("copy-vendor: missing " + src + ". Run `npm ci` first.");
  process.exit(1);
}
mkdirSync(destDir, { recursive: true });
copyFileSync(src, dest);
console.log("copy-vendor: public/vendor/supabase.js written");
