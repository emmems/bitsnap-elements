export { ELEMENTS_CLIENT_TAG, ELEMENTS_VERSION } from "./version";

export {
  buildProductHrefTemplate,
  contrastForeground,
  DEFAULT_ACCENT,
  DEFAULT_HOST,
  DEFAULT_LOCALE,
  DEFAULT_THEME,
  mergeShopConfig,
  normalizeHost,
  parseTheme,
  readScriptConfig,
  safeHexColor,
  type ResolvedShopConfig,
  type ShopConfig,
  type ShopTheme,
} from "./config";

export {
  BITSNAP_CONTEXT_EVENT,
  BitsnapStoreController,
  cartItemCount,
  createBitsnapRuntime,
  getDefaultRuntime,
  resetDefaultRuntime,
  setDefaultRuntime,
  type BitsnapContextRequestDetail,
  type BitsnapRuntime,
  type CartDrawerHandle,
} from "./context";

export {
  dispatchBitsnapEvent,
  type BitsnapCartChangeDetail,
  type BitsnapCheckoutCompleteDetail,
  type BitsnapCheckoutStartDetail,
  type BitsnapErrorDetail,
  type BitsnapPaymentsSoonDetail,
} from "./events";

export { trustedComingSoonUrl } from "./coming-soon";

export { baseStyles } from "./styles";

export { BitsnapProviderElement } from "./elements/provider";
export { BitsnapCartElement, type BitsnapCartMode } from "./elements/cart";
export { BitsnapProductsElement } from "./elements/products";
export {
  BitsnapBuyButtonElement,
  type BitsnapBuyButtonMode,
} from "./elements/buy-button";
export { BitsnapInpostPayElement } from "./elements/inpost-pay";
export {
  BitsnapGooglePayElement,
  resetGooglePayLoader,
} from "./elements/google-pay";
export { BitsnapApplePayElement } from "./elements/apple-pay";
export { BitsnapRevolutPayElement } from "./elements/revolut-pay";

export {
  BITSNAP_ELEMENT_TAGS,
  registerBitsnapElements,
} from "./register-helper";
