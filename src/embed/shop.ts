import { ELEMENTS_VERSION } from "../version";

export interface ShopLoaderConfig {
  projectId?: string;
  host?: string;
  locale?: string;
  theme?: "light" | "dark" | "auto";
  accent?: string;
  storageKeyPrefix?: string;
  productHref?: string;
  uiUrl?: string;
  lazy?: boolean;
}

export interface MountProductsOptions {
  pageSize?: number;
  showCartOnAdd?: boolean;
  productHref?: string;
  category?: string;
}

export interface MountCartOptions {
  mode?: "floating" | "trigger" | "headless";
  open?: boolean;
}

export interface MountExpressOptions {
  productId?: string;
  quantity?: number;
  test?: boolean;
}

export interface BitsnapShopUIBridge {
  openCart(): void;
  closeCart(): void;
  addToCart(productId: string, quantity?: number, openCart?: boolean): void;
  getCartCount(): number;
  syncConfig(config: ShopLoaderConfig): void;
}

export interface BitsnapShopAPI {
  readonly version: string;
  loaded: boolean;
  q: Array<unknown>;
  _config: ShopLoaderConfig;
  _attachUI(bridge: BitsnapShopUIBridge): void;
  init(config: ShopLoaderConfig): void;
  addToCart(
    productId: string,
    quantity?: number,
    options?: { openCart?: boolean },
  ): void;
  openCart(): void;
  closeCart(): void;
  getCartCount(): number;
  onCartChange(listener: (count: number) => void): () => void;
  mountProducts(
    target: string | HTMLElement,
    options?: MountProductsOptions,
  ): HTMLElement | null;
  mountCart(
    target: string | HTMLElement,
    options?: MountCartOptions,
  ): HTMLElement | null;
  mountInPostPay(
    target: string | HTMLElement,
    options?: MountExpressOptions,
  ): HTMLElement | null;
  mountRevolutPay(
    target: string | HTMLElement,
    options?: MountExpressOptions,
  ): HTMLElement | null;
  scan(root?: ParentNode): void;
  destroy(): void;
}

declare global {
  interface Window {
    BitsnapShop?: BitsnapShopAPI & { q?: Array<unknown> };
  }
}

const CUSTOM_TAG_SELECTOR =
  "bitsnap-provider,bitsnap-cart,bitsnap-products,bitsnap-buy-button,bitsnap-inpost-pay,bitsnap-google-pay,bitsnap-apple-pay,bitsnap-revolut-pay";

const DEFAULT_HOST = "https://bitsnap.pl";
const CART_KEY = "checkout";

function normalizeHost(host?: string | null): string {
  if (host == null) return DEFAULT_HOST;
  const trimmed = host.trim();
  if (trimmed === "") return "";
  try {
    const u = new URL(trimmed);
    if (u.protocol !== "https:" && u.protocol !== "http:") return DEFAULT_HOST;
    return u.origin + u.pathname.replace(/\/+$/, "");
  } catch {
    return DEFAULT_HOST;
  }
}

function findLoaderScript(): HTMLScriptElement | null {
  if (typeof document === "undefined") return null;
  if (document.currentScript instanceof HTMLScriptElement) {
    return document.currentScript;
  }
  return (
    document.querySelector<HTMLScriptElement>(
      "script[data-project], script[data-project-id], script[src*='shop.js']",
    ) ?? null
  );
}

function readScriptAttrs(script: HTMLScriptElement | null): ShopLoaderConfig {
  if (!script) return {};
  const cfg: ShopLoaderConfig = {};
  const projectId =
    script.getAttribute("data-project") ??
    script.getAttribute("data-project-id");
  if (projectId?.trim()) cfg.projectId = projectId.trim();

  const host = script.getAttribute("data-host");
  if (host != null) cfg.host = normalizeHost(host);

  const locale = script.getAttribute("data-locale");
  if (locale?.trim()) cfg.locale = locale.trim();

  const theme = script.getAttribute("data-theme")?.trim().toLowerCase();
  if (theme === "light" || theme === "dark" || theme === "auto") {
    cfg.theme = theme;
  }

  const accent = script.getAttribute("data-accent");
  if (accent?.trim()) cfg.accent = accent.trim();

  const prefix = script.getAttribute("data-storage-key-prefix");
  if (prefix != null) cfg.storageKeyPrefix = prefix;

  const productHref = script.getAttribute("data-product-href");
  if (productHref?.trim()) cfg.productHref = productHref.trim();

  const uiUrl = script.getAttribute("data-ui-url");
  if (uiUrl?.trim()) cfg.uiUrl = uiUrl.trim();

  if (script.hasAttribute("data-lazy")) {
    cfg.lazy = script.getAttribute("data-lazy") !== "false";
  }

  return cfg;
}

function deriveUiUrl(
  script: HTMLScriptElement | null,
  config: ShopLoaderConfig,
): string {
  if (config.uiUrl) return config.uiUrl;
  const src = script?.getAttribute("src") ?? script?.src;
  if (src) {
    try {
      const url = new URL(src, typeof location !== "undefined" ? location.href : DEFAULT_HOST);
      if (/shop\.js$/i.test(url.pathname)) {
        url.pathname = url.pathname.replace(/shop\.js$/i, "shop-ui.js");
        url.searchParams.set("v", ELEMENTS_VERSION);
        return url.toString();
      }
    } catch {
      // Fallback below
    }
  }
  const host = normalizeHost(config.host);
  return `${host}/embed/shop-ui.js?v=${encodeURIComponent(ELEMENTS_VERSION)}`;
}

function resolveTarget(target: string | HTMLElement): HTMLElement | null {
  if (typeof target === "string") {
    return typeof document !== "undefined"
      ? document.querySelector<HTMLElement>(target)
      : null;
  }
  return target ?? null;
}

export function createShopLoader(
  scriptOverride?: HTMLScriptElement | null,
): BitsnapShopAPI {
  const scriptEl =
    scriptOverride !== undefined ? scriptOverride : findLoaderScript();
  let config: ShopLoaderConfig = readScriptAttrs(scriptEl);
  let uiBridge: BitsnapShopUIBridge | null = null;
  let uiPromise: Promise<void> | null = null;
  let pendingAfterLoad: Array<() => void> = [];
  let observer: IntersectionObserver | null = null;
  let destroyed = false;

  const cartListeners = new Set<(count: number) => void>();

  function storageKey(): string {
    return `${config.storageKeyPrefix ?? ""}${CART_KEY}`;
  }

  function readLocalCart(): { products: Array<{ id: string; productID: string; quantity: number }> } {
    try {
      const raw = window.localStorage.getItem(storageKey());
      if (!raw) return { products: [] };
      const parsed = JSON.parse(raw) as {
        products?: Array<{ id: string; productID: string; quantity: number }>;
      };
      return {
        products: Array.isArray(parsed?.products) ? parsed.products : [],
      };
    } catch {
      return { products: [] };
    }
  }

  function writeLocalCart(products: Array<{ id: string; productID: string; quantity: number }>): void {
    try {
      const raw = window.localStorage.getItem(storageKey());
      const existing = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
      window.localStorage.setItem(
        storageKey(),
        JSON.stringify({ ...existing, products }),
      );
    } catch {
      // Storage blocked or quota exceeded.
    }
  }

  function getCartCount(): number {
    if (uiBridge) return uiBridge.getCartCount();
    const { products } = readLocalCart();
    let total = 0;
    for (const p of products) {
      total += typeof p.quantity === "number" && p.quantity > 0 ? p.quantity : 0;
    }
    return total;
  }

  function updateCountBadges(root: ParentNode = document): void {
    if (typeof document === "undefined") return;
    const count = String(getCartCount());
    const nodes = root.querySelectorAll("[data-bitsnap-cart-count]");
    for (const node of nodes) {
      node.textContent = count;
    }
  }

  function notifyCartChange(): void {
    const count = getCartCount();
    updateCountBadges();
    for (const fn of cartListeners) {
      try {
        fn(count);
      } catch {
        // Ignore subscriber error.
      }
    }
  }

  function loadUI(): Promise<void> {
    if (uiBridge) return Promise.resolve();
    if (uiPromise) return uiPromise;
    if (typeof document === "undefined") return Promise.resolve();

    const src = deriveUiUrl(scriptEl, config);
    uiPromise = new Promise<void>((resolve, reject) => {
      const existing = document.querySelector<HTMLScriptElement>(
        `script[data-bitsnap-ui="true"]`,
      );
      if (existing && api.loaded) {
        resolve();
        return;
      }
      const s = document.createElement("script");
      s.src = src;
      s.async = true;
      s.dataset.bitsnapUi = "true";
      s.addEventListener("load", () => resolve(), { once: true });
      s.addEventListener(
        "error",
        () => {
          uiPromise = null;
          s.remove();
          pendingAfterLoad = [];
          const err = new Error(`Failed to load ${src}`);
          if (typeof window !== "undefined") {
            window.dispatchEvent(
              new CustomEvent("bitsnap:error", {
                detail: {
                  source: "bitsnap-shop",
                  message: err.message,
                  cause: err,
                },
              }),
            );
          }
          reject(err);
        },
        { once: true },
      );
      document.head.appendChild(s);
    });
    return uiPromise;
  }

  function whenUIReady(fn: () => void): void {
    if (uiBridge) {
      fn();
      return;
    }
    pendingAfterLoad.push(fn);
    void loadUI().catch(() => {});
  }

  function handleDocumentClick(event: Event): void {
    if (destroyed) return;
    const target = event.target as Element | null;
    if (!target || typeof target.closest !== "function") return;

    const addTrigger = target.closest<HTMLElement>("[data-bitsnap-add]");
    if (addTrigger) {
      const productId = addTrigger.getAttribute("data-bitsnap-add")?.trim();
      if (productId) {
        const rawQty =
          addTrigger.getAttribute("data-bitsnap-qty") ??
          addTrigger.getAttribute("data-bitsnap-quantity");
        const qty = Math.max(1, Math.floor(Number(rawQty) || 1));
        const openCart = addTrigger.hasAttribute("data-bitsnap-open-cart")
          ? addTrigger.getAttribute("data-bitsnap-open-cart") !== "false"
          : false;
        api.addToCart(productId, qty, { openCart });
      }
      return;
    }

    const openTrigger = target.closest<HTMLElement>("[data-bitsnap-cart-open]");
    if (openTrigger) {
      api.openCart();
    }
  }

  function handleStorage(event: StorageEvent): void {
    if (destroyed) return;
    if (event.key === null || event.key === storageKey()) {
      notifyCartChange();
    }
  }

  function handleCartChangeEvent(): void {
    if (destroyed) return;
    notifyCartChange();
  }

  function scan(root: ParentNode = document): void {
    if (destroyed || typeof document === "undefined") return;
    updateCountBadges(root);

    const elements = root.querySelectorAll(CUSTOM_TAG_SELECTOR);
    if (elements.length === 0) return;

    if (
      config.lazy === true &&
      typeof IntersectionObserver !== "undefined" &&
      !uiBridge
    ) {
      if (!observer) {
        observer = new IntersectionObserver(
          (entries) => {
            if (entries.some((e) => e.isIntersecting)) {
              observer?.disconnect();
              observer = null;
              void loadUI().catch(() => {});
            }
          },
          { rootMargin: "200px" },
        );
      }
      for (const el of elements) {
        observer.observe(el);
      }
      return;
    }

    void loadUI().catch(() => {});
  }

  function mountElement(
    tag: string,
    target: string | HTMLElement,
    attrs: Record<string, string | boolean | number | undefined>,
  ): HTMLElement | null {
    const container = resolveTarget(target);
    if (!container || typeof document === "undefined") return null;
    const el = document.createElement(tag);
    for (const [key, val] of Object.entries(attrs)) {
      if (val === undefined || val === false) continue;
      if (val === true) {
        el.setAttribute(key, "");
      } else {
        el.setAttribute(key, String(val));
      }
    }
    container.appendChild(el);
    void loadUI().catch(() => {});
    return el;
  }

  const api: BitsnapShopAPI = {
    version: ELEMENTS_VERSION,
    loaded: false,
    q: [],
    get _config() {
      return config;
    },
    _attachUI(bridge) {
      uiBridge = bridge;
      api.loaded = true;
      bridge.syncConfig(config);
      const pending = pendingAfterLoad;
      pendingAfterLoad = [];
      for (const fn of pending) {
        try {
          fn();
        } catch {
          // Ignore queued callback error.
        }
      }
      notifyCartChange();
    },
    init(next) {
      config = { ...config, ...next };
      uiBridge?.syncConfig(config);
      scan();
    },
    addToCart(productId, quantity = 1, options) {
      const id = productId?.trim();
      if (!id) return;
      const qty = Math.max(1, Math.floor(Number(quantity) || 1));

      if (uiBridge) {
        uiBridge.addToCart(id, qty, options?.openCart);
        notifyCartChange();
        return;
      }

      const { products } = readLocalCart();
      const idx = products.findIndex((p) => p.productID === id);
      if (idx >= 0) {
        products[idx] = { ...products[idx], quantity: products[idx].quantity + qty };
      } else {
        products.push({
          id: `bs_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
          productID: id,
          quantity: qty,
        });
      }
      writeLocalCart(products);
      notifyCartChange();

      if (options?.openCart) {
        api.openCart();
      }
    },
    openCart() {
      whenUIReady(() => {
        uiBridge?.openCart();
      });
    },
    closeCart() {
      if (uiBridge) {
        uiBridge.closeCart();
      }
    },
    getCartCount,
    onCartChange(listener) {
      cartListeners.add(listener);
      return () => {
        cartListeners.delete(listener);
      };
    },
    mountProducts(target, options = {}) {
      return mountElement("bitsnap-products", target, {
        "page-size": options.pageSize,
        "show-cart-on-add": options.showCartOnAdd,
        "product-href": options.productHref,
        category: options.category,
      });
    },
    mountCart(target, options = {}) {
      return mountElement("bitsnap-cart", target, {
        mode: options.mode,
        open: options.open,
      });
    },
    mountInPostPay(target, options = {}) {
      return mountElement("bitsnap-inpost-pay", target, {
        "product-id": options.productId,
        quantity: options.quantity,
      });
    },
    mountRevolutPay(target, options = {}) {
      return mountElement("bitsnap-revolut-pay", target, {
        "product-id": options.productId,
        quantity: options.quantity,
        test: options.test,
      });
    },
    scan,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      if (typeof document !== "undefined") {
        document.removeEventListener("click", handleDocumentClick);
        document.removeEventListener("bitsnap:cart-change", handleCartChangeEvent);
      }
      if (typeof window !== "undefined") {
        window.removeEventListener("storage", handleStorage);
      }
      observer?.disconnect();
      observer = null;
      cartListeners.clear();
      pendingAfterLoad = [];
    },
  };

  if (typeof document !== "undefined") {
    document.addEventListener("click", handleDocumentClick);
    document.addEventListener("bitsnap:cart-change", handleCartChangeEvent);
  }
  if (typeof window !== "undefined") {
    window.addEventListener("storage", handleStorage);
  }

  return api;
}

function replayQueue(api: BitsnapShopAPI, queue: Array<unknown>): void {
  for (const entry of queue) {
    try {
      if (typeof entry === "function") {
        (entry as (shop: BitsnapShopAPI) => void)(api);
      } else if (Array.isArray(entry) && typeof entry[0] === "string") {
        const [method, ...args] = entry;
        const fn = (api as unknown as Record<string, unknown>)[method];
        if (typeof fn === "function") {
          (fn as (...a: unknown[]) => unknown).apply(api, args);
        }
      }
    } catch {
      // Never abort replay on a single bad queued command.
    }
  }
}

export function bootstrapShopLoader(
  scriptOverride?: HTMLScriptElement | null,
): BitsnapShopAPI {
  const existing =
    typeof window !== "undefined" ? window.BitsnapShop : undefined;
  const existingQueue = Array.isArray(existing?.q) ? existing.q.slice() : [];
  if (existing && typeof existing.destroy === "function") {
    existing.destroy();
  }

  const api = createShopLoader(scriptOverride);
  if (typeof window !== "undefined") {
    window.BitsnapShop = api;
  }

  replayQueue(api, existingQueue);

  if (typeof document !== "undefined") {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", () => api.scan(), {
        once: true,
      });
    } else {
      api.scan();
    }
    window.dispatchEvent(
      new CustomEvent("bitsnap:shop:ready", { detail: { shop: api } }),
    );
  }

  return api;
}

if (typeof window !== "undefined") {
  bootstrapShopLoader();
}
