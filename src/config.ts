import {
  DEFAULT_HOST,
  DEFAULT_LOCALE,
  normalizeLocale,
  type FetchLike,
  type StorageAdapter,
} from "@bitsnap/core";

export type ShopTheme = "light" | "dark" | "auto";

export interface ShopConfig {
  projectId?: string;
  host?: string;
  locale?: string;
  theme?: ShopTheme;
  accent?: string;
  storageKeyPrefix?: string;
  productHref?: string;
  storage?: StorageAdapter | null;
  fetch?: FetchLike;
}

export interface ResolvedShopConfig {
  readonly projectId: string;
  readonly host: string;
  readonly locale: string;
  readonly theme: ShopTheme;
  readonly accent: string;
  readonly accentFg: "#ffffff" | "#111111";
  readonly storageKeyPrefix: string;
  readonly productHref?: string;
  readonly storage?: StorageAdapter | null;
  readonly fetch?: FetchLike;
}

export const DEFAULT_ACCENT = "#111827";
export const DEFAULT_THEME: ShopTheme = "auto";
export { DEFAULT_HOST, DEFAULT_LOCALE };

const HEX3_RE = /^#([0-9a-f]{3})$/i;
const HEX6_RE = /^#([0-9a-f]{6})$/i;

/**
 * Validates a CSS hex color (`#RGB` or `#RRGGBB`) and expands 3-digit shorthand.
 * Returns `fallback` for invalid or unsafe input.
 */
export function safeHexColor(
  input: string | null | undefined,
  fallback: string = DEFAULT_ACCENT,
): string {
  const raw = input?.trim();
  if (!raw) return fallback;
  if (HEX6_RE.test(raw)) {
    return raw.toLowerCase();
  }
  const m3 = HEX3_RE.exec(raw);
  if (m3) {
    const [r, g, b] = m3[1];
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  return fallback;
}

function srgbToLinear(channel: number): number {
  const c = channel / 255;
  return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

/**
 * Returns `#ffffff` or `#111111` based on WCAG relative luminance of `hex`.
 */
export function contrastForeground(hex: string): "#ffffff" | "#111111" {
  const normalized = safeHexColor(hex, DEFAULT_ACCENT);
  const r = parseInt(normalized.slice(1, 3), 16);
  const g = parseInt(normalized.slice(3, 5), 16);
  const b = parseInt(normalized.slice(5, 7), 16);
  const luminance =
    0.2126 * srgbToLinear(r) +
    0.7152 * srgbToLinear(g) +
    0.0722 * srgbToLinear(b);
  return luminance > 0.35 ? "#111111" : "#ffffff";
}

/**
 * Normalizes a Bitsnap API host origin. Allows `""` for same-origin and
 * `http:` / `https:` URLs; strips trailing slashes; rejects unsafe protocols.
 */
export function normalizeHost(
  host: string | null | undefined,
  fallback: string = DEFAULT_HOST,
): string {
  if (host == null) return fallback;
  const trimmed = host.trim();
  if (trimmed === "") return "";
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      return fallback;
    }
    return parsed.origin + parsed.pathname.replace(/\/+$/, "");
  } catch {
    return fallback;
  }
}

export function parseTheme(
  value: string | null | undefined,
  fallback: ShopTheme = DEFAULT_THEME,
): ShopTheme {
  const normalized = value?.trim().toLowerCase();
  if (normalized === "light" || normalized === "dark" || normalized === "auto") {
    return normalized;
  }
  return fallback;
}

/**
 * Reads `data-*` configuration attributes from a `<script>` element
 * (defaults to `document.currentScript` or the first `<script data-project>`).
 */
export function readScriptConfig(
  script?: HTMLScriptElement | null,
): Partial<ShopConfig> {
  let el: HTMLScriptElement | null = script ?? null;
  if (el == null && typeof document !== "undefined") {
    if (document.currentScript instanceof HTMLScriptElement) {
      el = document.currentScript;
    } else {
      el = document.querySelector<HTMLScriptElement>(
        "script[data-project], script[data-project-id]",
      );
    }
  }
  if (el == null) return {};

  const cfg: Partial<ShopConfig> = {};
  const projectId =
    el.getAttribute("data-project") ?? el.getAttribute("data-project-id");
  if (projectId?.trim()) cfg.projectId = projectId.trim();

  const host = el.getAttribute("data-host");
  if (host != null) cfg.host = normalizeHost(host);

  const locale = el.getAttribute("data-locale");
  if (locale?.trim()) cfg.locale = locale.trim();

  const theme = el.getAttribute("data-theme");
  if (theme?.trim()) cfg.theme = parseTheme(theme);

  const accent = el.getAttribute("data-accent");
  if (accent?.trim()) cfg.accent = safeHexColor(accent);

  const storageKeyPrefix = el.getAttribute("data-storage-key-prefix");
  if (storageKeyPrefix != null) cfg.storageKeyPrefix = storageKeyPrefix;

  const productHref = el.getAttribute("data-product-href");
  if (productHref?.trim()) cfg.productHref = productHref.trim();

  return cfg;
}

/**
 * Merges one or more partial shop configs (later entries override earlier ones).
 */
export function mergeShopConfig(
  ...configs: Array<Partial<ShopConfig> | undefined>
): ResolvedShopConfig {
  const merged: ShopConfig = {};
  for (const cfg of configs) {
    if (!cfg) continue;
    if (cfg.projectId !== undefined && cfg.projectId.trim() !== "") {
      merged.projectId = cfg.projectId.trim();
    }
    if (cfg.host !== undefined) {
      merged.host = cfg.host;
    }
    if (cfg.locale !== undefined && cfg.locale.trim() !== "") {
      merged.locale = cfg.locale.trim();
    }
    if (cfg.theme !== undefined) {
      merged.theme = cfg.theme;
    }
    if (cfg.accent !== undefined && cfg.accent.trim() !== "") {
      merged.accent = cfg.accent;
    }
    if (cfg.storageKeyPrefix !== undefined) {
      merged.storageKeyPrefix = cfg.storageKeyPrefix;
    }
    if (cfg.productHref !== undefined && cfg.productHref.trim() !== "") {
      merged.productHref = cfg.productHref.trim();
    }
    if (cfg.storage !== undefined) {
      merged.storage = cfg.storage;
    }
    if (cfg.fetch !== undefined) {
      merged.fetch = cfg.fetch;
    }
  }

  const accent = safeHexColor(merged.accent, DEFAULT_ACCENT);
  return {
    projectId: merged.projectId ?? "",
    host: normalizeHost(merged.host, DEFAULT_HOST),
    locale: normalizeLocale(merged.locale) ?? DEFAULT_LOCALE,
    theme: parseTheme(merged.theme, DEFAULT_THEME),
    accent,
    accentFg: contrastForeground(accent),
    storageKeyPrefix: merged.storageKeyPrefix ?? "",
    ...(merged.productHref != null ? { productHref: merged.productHref } : {}),
    ...(merged.storage !== undefined ? { storage: merged.storage } : {}),
    ...(merged.fetch !== undefined ? { fetch: merged.fetch } : {}),
  };
}

/**
 * Interpolates `{id}` and `{slug}` in a product URL template.
 * Rejects non-http(s) / unsafe schemes such as `javascript:` or `data:`.
 */
export function buildProductHrefTemplate(
  template: string | null | undefined,
  product: { id: string; uniqueSlug?: string | null },
): string | undefined {
  const trimmed = template?.trim();
  if (!trimmed) return undefined;

  const slug = product.uniqueSlug?.trim() || product.id;
  const result = trimmed
    .replace(/\{id\}/g, encodeURIComponent(product.id))
    .replace(/\{slug\}/g, encodeURIComponent(slug));

  if (
    result.startsWith("/") ||
    result.startsWith("./") ||
    result.startsWith("../")
  ) {
    if (result.startsWith("//")) return undefined;
    return result;
  }

  try {
    const parsed = new URL(result);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.href;
    }
  } catch {
    // Reject invalid or relative-scheme strings.
  }
  return undefined;
}
