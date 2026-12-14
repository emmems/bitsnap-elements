import type {
  BitsnapApplePayProps,
  BitsnapBuyButtonProps,
  BitsnapCartProps,
  BitsnapGooglePayProps,
  BitsnapInpostPayProps,
  BitsnapProductsProps,
  BitsnapProviderProps,
  BitsnapRevolutPayProps,
} from "./jsx.js";

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace svelteHTML {
    interface IntrinsicElements {
      "bitsnap-provider": BitsnapProviderProps;
      "bitsnap-cart": BitsnapCartProps;
      "bitsnap-products": BitsnapProductsProps;
      "bitsnap-buy-button": BitsnapBuyButtonProps;
      "bitsnap-inpost-pay": BitsnapInpostPayProps;
      "bitsnap-google-pay": BitsnapGooglePayProps;
      "bitsnap-apple-pay": BitsnapApplePayProps;
      "bitsnap-revolut-pay": BitsnapRevolutPayProps;
    }
  }
}

export {};
