#!/usr/bin/env node
/**
 * Nitro bundles @electric-sql/pglite into the server function, but the wasm
 * and data files stay as `new URL("./pglite.data", import.meta.url)`. Copy
 * them beside the bundled module so preview and a DATABASE_URL-less deploy
 * can open PGLite instead of crashing the process on ENOENT.
 */
import { copyFileSync, existsSync, readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SRC = join(ROOT, "node_modules/@electric-sql/pglite/dist");
const FILES = ["pglite.data", "pglite.wasm", "initdb.wasm"];
const NEEDLE = "electric-sql__pglite.mjs";

function findBundles(dir, out = []) {
  let entries;
  try {
    entries = readdirSync(dir);
  } catch {
    return out;
  }
  for (const name of entries) {
    const path = join(dir, name);
    let st;
    try {
      st = statSync(path);
    } catch {
      continue;
    }
    if (st.isDirectory()) findBundles(path, out);
    else if (name === NEEDLE) out.push(path);
  }
  return out;
}

const bundles = findBundles(join(ROOT, ".vercel/output"));
if (!bundles.length) {
  console.error("[pglite-assets] no bundled pglite module under .vercel/output — skip");
  process.exit(0);
}

for (const bundle of bundles) {
  const destDir = dirname(bundle);
  for (const file of FILES) {
    const from = join(SRC, file);
    if (!existsSync(from)) {
      console.error(`[pglite-assets] missing ${from}`);
      process.exit(1);
    }
    copyFileSync(from, join(destDir, file));
  }
  console.log(`[pglite-assets] copied next to ${bundle}`);
}
