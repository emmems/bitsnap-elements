import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { builtinModules, createRequire } from "node:module";
import { join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";

const rootDir = resolve(fileURLToPath(new URL("..", import.meta.url)));
const distDir = join(rootDir, "dist");
const pkg = JSON.parse(readFileSync(join(rootDir, "package.json"), "utf8"));
const isPublishCheck = process.argv.includes("--publish");

const MAX_SHOP_GZIP_BYTES = 12 * 1024;
const MAX_SHOP_UI_GZIP_BYTES = 45 * 1024;
const MAX_TOTAL_EMBED_GZIP_BYTES = 55 * 1024;

const FORBIDDEN_PATTERNS = [
  { label: "react", regex: /["']react(?:\/[^"']*)?["']/ },
  { label: "react-dom", regex: /["']react-dom(?:\/[^"']*)?["']/ },
  { label: "@radix-ui", regex: /["']@radix-ui\/[^"']+["']/ },
  { label: "zod", regex: /["']zod(?:\/[^"']*)?["']/ },
  { label: "tailwindcss", regex: /["']tailwindcss(?:\/[^"']*)?["']/ },
  { label: "lucide-react", regex: /["']lucide-react(?:\/[^"']*)?["']/ },
  { label: "zustand", regex: /["']zustand(?:\/[^"']*)?["']/ },
  { label: "node:*", regex: /["']node:[^"']+["']/ },
];

const NODE_BUILTINS = new Set(
  builtinModules.flatMap((m) => {
    const bare = m.replace(/^node:/, "");
    return [bare, `node:${bare}`];
  }),
);

const DECLARED_DEPS = new Set(Object.keys(pkg.dependencies ?? {}));

function walkFiles(dir) {
  const results = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      results.push(...walkFiles(full));
    } else {
      results.push(full);
    }
  }
  return results;
}

function extractImportSpecifiers(content) {
  const specifiers = new Set();
  const fromRe =
    /(?:^|[\s;}])(?:import|export)\s*(?:[^"'`;]*?\bfrom\s*)["']([^"']+)["']/gm;
  const sideEffectRe = /(?:^|[\s;}])import\s*["']([^"']+)["']/gm;
  const dynImportRe = /\bimport\s*\(\s*["']([^"']+)["']\s*\)/g;
  const reqRe = /\brequire\s*\(\s*["']([^"']+)["']\s*\)/g;

  for (const re of [fromRe, sideEffectRe, dynImportRe, reqRe]) {
    for (const match of content.matchAll(re)) {
      if (match[1]) specifiers.add(match[1]);
    }
  }
  return [...specifiers];
}

function packageNameFromSpecifier(specifier) {
  if (specifier.startsWith("@")) {
    const [scope, name] = specifier.split("/");
    return name ? `${scope}/${name}` : specifier;
  }
  return specifier.split("/")[0];
}

function formatKb(bytes) {
  return (bytes / 1024).toFixed(2);
}

if (!existsSync(distDir)) {
  console.error("FAIL: dist/ does not exist. Run build first.");
  process.exit(1);
}

const distFiles = walkFiles(distDir);
if (distFiles.length === 0) {
  console.error("FAIL: dist/ is empty. Run build first.");
  process.exit(1);
}

let failures = 0;

// 0. Publish guard: block publishing if any runtime dependency uses a local file: spec
if (isPublishCheck) {
  for (const field of [
    "dependencies",
    "peerDependencies",
    "optionalDependencies",
  ]) {
    const deps = pkg[field] ?? {};
    for (const [depName, depVersion] of Object.entries(deps)) {
      if (typeof depVersion === "string" && depVersion.startsWith("file:")) {
        console.error(
          `FAIL: ${field}.${depName} uses local spec "${depVersion}". Replace it with a published semver range (e.g. "^0.1.0") before publishing to npm.`,
        );
        failures++;
      }
    }
  }
}

// 1. Scan all built JS/CJS/MJS/DTS files for forbidden references
for (const file of distFiles) {
  if (!/\.(?:[cm]?js|d\.[cm]?ts)$/.test(file)) continue;
  const content = readFileSync(file, "utf8");
  for (const { label, regex } of FORBIDDEN_PATTERNS) {
    if (regex.test(content)) {
      console.error(
        `FAIL: Forbidden reference (${label}) found in ${relative(rootDir, file)}`,
      );
      failures++;
    }
  }
}

// 2. Validate external imports in library bundles (skip IIFE embeds)
for (const file of distFiles) {
  if (!/\.(?:[cm]?js)$/.test(file)) continue;
  if (relative(distDir, file).startsWith("embed/")) continue;
  const content = readFileSync(file, "utf8");
  for (const spec of extractImportSpecifiers(content)) {
    if (spec.startsWith("./") || spec.startsWith("../")) continue;
    const bareRoot = spec.replace(/^node:/, "").split("/")[0];
    if (
      spec.startsWith("node:") ||
      NODE_BUILTINS.has(spec) ||
      NODE_BUILTINS.has(bareRoot)
    ) {
      console.error(
        `FAIL: Node builtin import "${spec}" found in ${relative(rootDir, file)}`,
      );
      failures++;
      continue;
    }
    const pkgName = packageNameFromSpecifier(spec);
    if (!DECLARED_DEPS.has(pkgName)) {
      console.error(
        `FAIL: Undeclared external import "${spec}" (package "${pkgName}") found in ${relative(rootDir, file)}`,
      );
      failures++;
    }
  }
}

// 3. Verify package.json exports resolve cleanly
const require = createRequire(import.meta.url);
const exportsEntries = Object.entries(pkg.exports).filter(
  ([key]) => key !== "./package.json",
);

console.log("\nPackage exports verification:");
console.log("─".repeat(90));

for (const [subpath, target] of exportsEntries) {
  if (typeof target === "string") {
    const full = resolve(rootDir, target);
    if (!existsSync(full)) {
      console.error(`FAIL: Missing file for export "${subpath}": ${target}`);
      failures++;
    } else {
      console.log(`${subpath.padEnd(20)} OK -> ${target}`);
    }
    continue;
  }

  if (target.types && !target.import && !target.require) {
    const dtsPath = resolve(rootDir, target.types);
    if (!existsSync(dtsPath)) {
      console.error(
        `FAIL: Missing type declaration for export "${subpath}": ${target.types}`,
      );
      failures++;
    } else {
      console.log(`${subpath.padEnd(20)} OK (types) -> ${target.types}`);
    }
    continue;
  }

  const esmPath = resolve(rootDir, target.import.default);
  const cjsPath = resolve(rootDir, target.require.default);
  const esmDts = resolve(rootDir, target.import.types);
  const cjsDts = resolve(rootDir, target.require.types);

  for (const p of [esmPath, cjsPath, esmDts, cjsDts]) {
    if (!existsSync(p)) {
      console.error(
        `FAIL: Missing file for export "${subpath}": ${relative(rootDir, p)}`,
      );
      failures++;
    }
  }

  let esmExports = [];
  let cjsExports = [];
  try {
    const esmMod = await import(pathToFileURL(esmPath).href);
    esmExports = Object.keys(esmMod).sort();
  } catch (err) {
    console.error(`FAIL: ESM import failed for "${subpath}":`, err);
    failures++;
  }

  try {
    const cjsMod = require(cjsPath);
    cjsExports = Object.keys(cjsMod).sort();
  } catch (err) {
    console.error(`FAIL: CJS require failed for "${subpath}":`, err);
    failures++;
  }

  const esmSet = new Set(esmExports);
  const cjsSet = new Set(cjsExports);
  const onlyInEsm = esmExports.filter((k) => !cjsSet.has(k));
  const onlyInCjs = cjsExports.filter((k) => !esmSet.has(k));
  if (onlyInEsm.length > 0 || onlyInCjs.length > 0) {
    console.error(
      `FAIL: ESM/CJS export mismatch for "${subpath}": onlyInEsm=[${onlyInEsm.join(", ")}] onlyInCjs=[${onlyInCjs.join(", ")}]`,
    );
    failures++;
  } else {
    console.log(
      `${subpath.padEnd(20)} OK (ESM/CJS: ${esmExports.length} exports)`,
    );
  }
}

// 4. Verify embed bundle size budgets
const shopPath = join(distDir, "embed", "shop.js");
const shopUiPath = join(distDir, "embed", "shop-ui.js");

const shopBuf = readFileSync(shopPath);
const shopGzip = gzipSync(shopBuf).length;
const shopUiBuf = readFileSync(shopUiPath);
const shopUiGzip = gzipSync(shopUiBuf).length;
const totalEmbedGzip = shopGzip + shopUiGzip;

console.log("\nEmbed bundle sizes:");
console.log("─".repeat(90));
console.log(
  `dist/embed/shop.js    raw: ${formatKb(shopBuf.length).padStart(7)} KB | gzip: ${formatKb(shopGzip).padStart(6)} KB (limit <= ${formatKb(MAX_SHOP_GZIP_BYTES)} KB)`,
);
console.log(
  `dist/embed/shop-ui.js raw: ${formatKb(shopUiBuf.length).padStart(7)} KB | gzip: ${formatKb(shopUiGzip).padStart(6)} KB (limit <= ${formatKb(MAX_SHOP_UI_GZIP_BYTES)} KB)`,
);
console.log(
  `total embed           raw: ${formatKb(shopBuf.length + shopUiBuf.length).padStart(7)} KB | gzip: ${formatKb(totalEmbedGzip).padStart(6)} KB (limit <= ${formatKb(MAX_TOTAL_EMBED_GZIP_BYTES)} KB)`,
);
console.log("─".repeat(90));

if (shopGzip > MAX_SHOP_GZIP_BYTES) {
  console.error(
    `FAIL: dist/embed/shop.js gzip (${formatKb(shopGzip)} KB) exceeds ${formatKb(MAX_SHOP_GZIP_BYTES)} KB budget.`,
  );
  failures++;
}
if (shopUiGzip > MAX_SHOP_UI_GZIP_BYTES) {
  console.error(
    `FAIL: dist/embed/shop-ui.js gzip (${formatKb(shopUiGzip)} KB) exceeds ${formatKb(MAX_SHOP_UI_GZIP_BYTES)} KB budget.`,
  );
  failures++;
}
if (totalEmbedGzip > MAX_TOTAL_EMBED_GZIP_BYTES) {
  console.error(
    `FAIL: combined embed gzip (${formatKb(totalEmbedGzip)} KB) exceeds ${formatKb(MAX_TOTAL_EMBED_GZIP_BYTES)} KB budget.`,
  );
  failures++;
}

if (failures > 0) {
  console.error(`\nverify-package FAILED with ${failures} error(s).`);
  process.exit(1);
}

console.log(
  "\nverify-package PASSED: zero forbidden deps, all exports valid, embed budgets met.",
);
