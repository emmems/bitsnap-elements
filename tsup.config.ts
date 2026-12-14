import { defineConfig } from "tsup";
import { version } from "./package.json";

const sharedDefine = {
  __BITSNAP_ELEMENTS_VERSION__: JSON.stringify(version),
};

export default defineConfig([
  // Library ESM + CJS entrypoints (externalizes lit & @bitsnap/core)
  {
    entry: {
      index: "src/index.ts",
      register: "src/register.ts",
    },
    format: ["esm", "cjs"],
    dts: true,
    splitting: true,
    sourcemap: true,
    clean: true,
    treeshake: true,
    minify: true,
    platform: "browser",
    target: "es2020",
    external: ["lit", /^lit\//, "@bitsnap/core", /^@bitsnap\/core\//],
    define: sharedDefine,
  },
  // Stage 1 embed: lightweight loader (IIFE, ES2020, <= 12 KB gzip)
  {
    entry: {
      "embed/shop": "src/embed/shop.ts",
    },
    format: ["iife"],
    outExtension: () => ({ js: ".js" }),
    dts: false,
    splitting: false,
    sourcemap: true,
    clean: false,
    treeshake: true,
    minify: true,
    platform: "browser",
    target: "es2020",
    noExternal: [/.*/],
    define: sharedDefine,
  },
  // Stage 2 embed: UI bundle with Lit + @bitsnap/core subpaths (IIFE, ES2020, <= 45 KB gzip)
  {
    entry: {
      "embed/shop-ui": "src/embed/shop-ui.ts",
    },
    format: ["iife"],
    outExtension: () => ({ js: ".js" }),
    dts: false,
    splitting: false,
    sourcemap: true,
    clean: false,
    treeshake: true,
    minify: true,
    platform: "browser",
    target: "es2020",
    noExternal: [/.*/],
    define: sharedDefine,
  },
]);
