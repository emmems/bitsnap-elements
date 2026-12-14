import { copyFileSync, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = resolve(fileURLToPath(new URL("..", import.meta.url)));
const srcTypesDir = join(rootDir, "src", "types");
const distTypesDir = join(rootDir, "dist", "types");

mkdirSync(distTypesDir, { recursive: true });

for (const name of ["jsx.d.ts", "vue.d.ts", "svelte.d.ts", "astro.d.ts"]) {
  const from = join(srcTypesDir, name);
  const to = join(distTypesDir, name);
  mkdirSync(dirname(to), { recursive: true });
  copyFileSync(from, to);
}
