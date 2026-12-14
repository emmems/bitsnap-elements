import {
  cartItemCount,
  getDefaultRuntime,
  setDefaultRuntime,
} from "../context";
import { registerBitsnapElements } from "../register-helper";
import type { BitsnapShopAPI, ShopLoaderConfig } from "./shop";

function ensureFloatingCart(): void {
  if (typeof document === "undefined") return;
  if (!document.querySelector("bitsnap-cart")) {
    const el = document.createElement("bitsnap-cart");
    el.setAttribute("mode", "floating");
    document.body?.appendChild(el);
  }
}

function attachToShopLoader(): void {
  if (typeof window === "undefined") return;
  const shop = window.BitsnapShop as BitsnapShopAPI | undefined;
  if (!shop || typeof shop._attachUI !== "function") return;

  if (shop._config && Object.keys(shop._config).length > 0) {
    setDefaultRuntime(shop._config);
  }

  shop._attachUI({
    syncConfig(cfg: ShopLoaderConfig) {
      setDefaultRuntime(cfg);
    },
    openCart() {
      ensureFloatingCart();
      getDefaultRuntime().openCart();
    },
    closeCart() {
      getDefaultRuntime().closeCart();
    },
    addToCart(productId: string, quantity = 1, openCart = false) {
      const rt = getDefaultRuntime();
      rt.store.addProduct({ productID: productId, quantity });
      if (openCart) {
        ensureFloatingCart();
        rt.openCart();
      }
    },
    getCartCount() {
      return cartItemCount(getDefaultRuntime().store.getSnapshot());
    },
  });
}

registerBitsnapElements();
attachToShopLoader();
