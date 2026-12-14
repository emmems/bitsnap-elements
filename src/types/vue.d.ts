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

declare module "vue" {
  export interface GlobalComponents {
    "bitsnap-provider": new () => { $props: BitsnapProviderProps };
    "bitsnap-cart": new () => { $props: BitsnapCartProps };
    "bitsnap-products": new () => { $props: BitsnapProductsProps };
    "bitsnap-buy-button": new () => { $props: BitsnapBuyButtonProps };
    "bitsnap-inpost-pay": new () => { $props: BitsnapInpostPayProps };
    "bitsnap-google-pay": new () => { $props: BitsnapGooglePayProps };
    "bitsnap-apple-pay": new () => { $props: BitsnapApplePayProps };
    "bitsnap-revolut-pay": new () => { $props: BitsnapRevolutPayProps };
  }
}

export {};
