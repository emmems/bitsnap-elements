import type { ReactiveController, ReactiveControllerHost } from "lit";
import {
  createBrowserStorage,
  prefixStorageKey,
} from "@bitsnap/core";
import {
  createCartStore,
  createWalletAvailability,
  DEFAULT_CART_STORAGE_KEY,
  type CartState,
  type CartStore,
  type StoredGooglePayConfig,
  type WalletAvailability,
} from "@bitsnap/core/cart";
import {
  mergeShopConfig,
  readScriptConfig,
  type ResolvedShopConfig,
  type ShopConfig,
} from "./config";
import { fetchOneClickAvailability } from "./rpc";

export const BITSNAP_CONTEXT_EVENT = "bitsnap:context-request";

export interface CartDrawerHandle {
  show(): void;
  close(): void;
  toggle(): void;
}

export interface BitsnapRuntime {
  readonly config: ResolvedShopConfig;
  readonly store: CartStore;
  readonly walletAvailability: WalletAvailability;
  openCart(): void;
  closeCart(): void;
  toggleCart(): void;
  registerCart(handle: CartDrawerHandle): () => void;
  onConfigChange(listener: () => void): () => void;
  updateConfig(next: Partial<ShopConfig>): void;
  destroy(): void;
}

export interface BitsnapContextRequestDetail {
  callback: (runtime: BitsnapRuntime) => void;
}

/**
 * Creates an isolated Bitsnap runtime (CartStore + WalletAvailability + Cart drawer registry).
 */
export function createBitsnapRuntime(
  initialConfig: Partial<ShopConfig> = {},
): BitsnapRuntime {
  let config = mergeShopConfig(initialConfig);
  const storage =
    config.storage === undefined ? createBrowserStorage("local") : config.storage;
  const resolvedConfig: () => ResolvedShopConfig = () => ({
    ...config,
    storage,
  });

  const store = createCartStore({
    storage,
    storageKey: prefixStorageKey(
      config.storageKeyPrefix,
      DEFAULT_CART_STORAGE_KEY,
    ),
    locale: config.locale,
  });

  const walletAvailability = createWalletAvailability({
    ask: (host, projectId) =>
      fetchOneClickAvailability({ ...resolvedConfig(), host, projectId }, projectId),
    host: () => config.host,
    readStored: () => store.getSnapshot().googlePayConfig as StoredGooglePayConfig | undefined,
    writeStored: (gp) => store.setGooglePayConfig(gp),
  });

  const cartHandles = new Set<CartDrawerHandle>();
  const configListeners = new Set<() => void>();

  return {
    get config() {
      return resolvedConfig();
    },
    store,
    walletAvailability,
    openCart() {
      for (const h of cartHandles) h.show();
    },
    closeCart() {
      for (const h of cartHandles) h.close();
    },
    toggleCart() {
      for (const h of cartHandles) h.toggle();
    },
    registerCart(handle) {
      cartHandles.add(handle);
      return () => {
        cartHandles.delete(handle);
      };
    },
    onConfigChange(listener) {
      configListeners.add(listener);
      return () => {
        configListeners.delete(listener);
      };
    },
    updateConfig(next) {
      config = mergeShopConfig(config, next);
      for (const listener of configListeners) {
        try {
          listener();
        } catch {
          // Ignore listener errors.
        }
      }
    },
    destroy() {
      store.destroy();
      walletAvailability.reset();
      cartHandles.clear();
      configListeners.clear();
    },
  };
}

let defaultRuntime: BitsnapRuntime | null = null;

function readWindowInitConfig(): Partial<ShopConfig> | undefined {
  if (typeof window === "undefined") return undefined;
  const shop = (window as unknown as { BitsnapShop?: { _config?: Partial<ShopConfig> } })
    .BitsnapShop;
  return shop?._config;
}

export function getDefaultRuntime(): BitsnapRuntime {
  if (defaultRuntime == null) {
    const scriptCfg = readScriptConfig();
    const winCfg = readWindowInitConfig();
    defaultRuntime = createBitsnapRuntime(mergeShopConfig(scriptCfg, winCfg));
  }
  return defaultRuntime;
}

export function setDefaultRuntime(config: Partial<ShopConfig>): BitsnapRuntime {
  if (defaultRuntime != null) {
    defaultRuntime.updateConfig(config);
    return defaultRuntime;
  }
  defaultRuntime = createBitsnapRuntime(config);
  return defaultRuntime;
}

export function resetDefaultRuntime(): void {
  if (defaultRuntime != null) {
    defaultRuntime.destroy();
    defaultRuntime = null;
  }
}

export function cartItemCount(state: CartState): number {
  let count = 0;
  for (const item of state.products) {
    count += item.quantity;
  }
  return count;
}

/**
 * Lit ReactiveController that resolves the nearest `<bitsnap-provider>` context
 * via a composed `bitsnap:context-request` event (or falls back to the default
 * runtime) and subscribes to `CartStore` updates.
 */
export class BitsnapStoreController implements ReactiveController {
  private readonly host: ReactiveControllerHost & HTMLElement;
  private _runtime: BitsnapRuntime | null = null;
  private unsubStore: (() => void) | null = null;
  private unsubConfig: (() => void) | null = null;
  private readonly onChange?: (state: CartState) => void;

  constructor(
    host: ReactiveControllerHost & HTMLElement,
    options?: { onChange?: (state: CartState) => void },
  ) {
    this.host = host;
    this.onChange = options?.onChange;
    host.addController(this);
  }

  get runtime(): BitsnapRuntime {
    if (this._runtime == null) {
      this._runtime = this.resolveRuntime();
    }
    return this._runtime;
  }

  get store(): CartStore {
    return this.runtime.store;
  }

  get config(): ResolvedShopConfig {
    return this.runtime.config;
  }

  get cartState(): CartState {
    return this.store.getSnapshot();
  }

  get totalCount(): number {
    return cartItemCount(this.cartState);
  }

  private resolveRuntime(): BitsnapRuntime {
    let resolved: BitsnapRuntime | null = null;
    const event = new CustomEvent<BitsnapContextRequestDetail>(
      BITSNAP_CONTEXT_EVENT,
      {
        bubbles: true,
        composed: true,
        cancelable: true,
        detail: {
          callback: (rt: BitsnapRuntime) => {
            resolved = rt;
          },
        },
      },
    );
    this.host.dispatchEvent(event);
    return resolved ?? getDefaultRuntime();
  }

  private subscribe(rt: BitsnapRuntime): void {
    this.unsubscribe();
    this._runtime = rt;
    this.unsubStore = rt.store.subscribe(() => {
      this.onChange?.(rt.store.getSnapshot());
      this.host.requestUpdate();
    });
    this.unsubConfig = rt.onConfigChange(() => {
      this.host.requestUpdate();
    });
  }

  private unsubscribe(): void {
    this.unsubStore?.();
    this.unsubStore = null;
    this.unsubConfig?.();
    this.unsubConfig = null;
  }

  rebind(): void {
    this.subscribe(this.resolveRuntime());
    this.host.requestUpdate();
  }

  hostConnected(): void {
    this.subscribe(this.resolveRuntime());
  }

  hostDisconnected(): void {
    this.unsubscribe();
  }
}
