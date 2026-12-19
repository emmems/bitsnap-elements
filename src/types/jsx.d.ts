import type {
  BitsnapCartChangeDetail,
  BitsnapCheckoutCompleteDetail,
  BitsnapCheckoutStartDetail,
  BitsnapErrorDetail,
  BitsnapPaymentsSoonDetail,
  ShopTheme,
} from "../index.js";

export interface BitsnapBaseProps {
  id?: string;
  class?: string;
  className?: string;
  style?: string | Record<string, string | number>;
  slot?: string;
  part?: string;
  children?: unknown;
  "onbitsnap:cart-change"?: (event: CustomEvent<BitsnapCartChangeDetail>) => void;
  "onbitsnap:checkout-start"?: (event: CustomEvent<BitsnapCheckoutStartDetail>) => void;
  "onbitsnap:checkout-complete"?: (event: CustomEvent<BitsnapCheckoutCompleteDetail>) => void;
  "onbitsnap:error"?: (event: CustomEvent<BitsnapErrorDetail>) => void;
  "onbitsnap:payments-soon"?: (event: CustomEvent<BitsnapPaymentsSoonDetail>) => void;
}

export interface BitsnapProviderProps extends BitsnapBaseProps {
  "project-id"?: string;
  host?: string;
  locale?: string;
  theme?: ShopTheme;
  accent?: string;
  "storage-key-prefix"?: string;
}

export interface BitsnapCartProps extends BitsnapBaseProps {
  mode?: "floating" | "trigger" | "headless";
  open?: boolean;
}

export interface BitsnapProductsProps extends BitsnapBaseProps {
  "page-size"?: number | string;
  "show-cart-on-add"?: boolean;
  "product-href"?: string;
  category?: string;
}

export interface BitsnapBuyButtonProps extends BitsnapBaseProps {
  "product-id"?: string;
  "variant-id"?: string;
  quantity?: number | string;
  "open-cart"?: boolean;
  mode?: "add" | "checkout";
  disabled?: boolean;
}

export interface BitsnapInpostPayProps extends BitsnapBaseProps {
  "product-id"?: string;
  quantity?: number | string;
}

export interface BitsnapGooglePayProps extends BitsnapBaseProps {
  "product-id"?: string;
  quantity?: number | string;
  "button-color"?: "default" | "black" | "white";
  test?: boolean;
}

export interface BitsnapApplePayProps extends BitsnapBaseProps {
  "product-id"?: string;
  quantity?: number | string;
}

export interface BitsnapRevolutPayProps extends BitsnapBaseProps {
  "product-id"?: string;
  quantity?: number | string;
  test?: boolean;
}

export interface BitsnapIntrinsicElements {
  "bitsnap-provider": BitsnapProviderProps;
  "bitsnap-cart": BitsnapCartProps;
  "bitsnap-products": BitsnapProductsProps;
  "bitsnap-buy-button": BitsnapBuyButtonProps;
  "bitsnap-inpost-pay": BitsnapInpostPayProps;
  "bitsnap-google-pay": BitsnapGooglePayProps;
  "bitsnap-apple-pay": BitsnapApplePayProps;
  "bitsnap-revolut-pay": BitsnapRevolutPayProps;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace JSX {
    interface IntrinsicElements extends BitsnapIntrinsicElements {}
  }
}

export {};
